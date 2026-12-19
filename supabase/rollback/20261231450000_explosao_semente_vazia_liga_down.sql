-- Inverso de supabase/migrations/20261231450000_explosao_semente_vazia_liga.sql: DESLIGA a chave public._explosao_semente_vazia() (`SELECT true` -> `SELECT false`, o texto EXATO da 420000, md5 c8ef4d93...).
-- Daqui para a frente o card NOVO volta a chegar PRE-PREENCHIDO a Explosao (a planejada vira "a separar", como antes da frente). NAO apaga nem muda NENHUM dado.
-- PRIMEIRO FREIO da volta. Sem guarda de dependencia (a 430000/440000 podem estar como estiverem): so aceita a chave no texto DEPOIS (esta migration) ou no ANTES (idempotente).
-- ORDEM DE VOLTA (LIFO): 450000_down (este) PRIMEIRO, o SITE logo depois; depois 510000_down -> 500000_down -> 480000_down -> 470000_down -> 469000_down -> 460000_down -> 440000_down -> 430000_down
--   -> 420000_down -> 410000_down -> 400000_down -> 380000_down. Com a chave ligada os _down da 420000/430000/440000 recusam: este vem sempre antes.
-- DECIDA ANTES DE VOLTAR O SITE (a 440000_down pode PARAR a volta no meio): se a 440000 esta viva e ha linha de aviamento de CAD JA CORTADO com 0 digitado (ou vazio) e planejada > 0, a 440000_down vai recusar
--   (lossg440_down: "N linhas de CAD cortado mudariam a baixa de aviamento ao voltar") - a baixa voltaria a cair na planejada e o estoque mudaria sozinho. Este _down conta essas linhas COM A MESMA CONTA da guarda (c)
--   da 440000_down (so linha com aviamento_id; lista: supabase/consultas/lossg_passo0_linhas.sql) e, se N > 0, PARA ANTES de mudar qualquer coisa (P0001 lossg450_down, nada muda) e explica as 2 saidas:
--   (a) aceitar que a baixa desses CADs volte a ser a planejada; (b) conferir linha a linha com o dono e corrigir os dados antes (NA VOLTA NAO use lossg_manter_estoque.sql: com a 440000 viva ele nao grava nada, e gravar a planejada mudaria o estoque na hora; na lista, "baixa_hoje" e a regra ANTIGA, para onde a volta leva). So segue com a confirmacao por SET de SESSAO com nome proprio (NAO SET LOCAL: este arquivo tem o proprio BEGIN):
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_baixa_voltar_450000='sim'" -f <este arquivo>. A 440000_down pedira a confirmacao dela (app.confirmo_baixa_voltar_440000): sao duas, de proposito.
-- FACA A VOLTA INTEIRA, SEM PAUSA: depois deste _down e do SITE antigo no ar, enquanto a 430000/440000 ainda estiverem vivas, o site antigo nao salva a Explosao em card com linha vazia
--   (explosao_versao_antiga: ele manda numero em linha NULL) e um Salvar do Sheet troca o vazio pela planejada (a 430000 desligada grava o que a tela manda). Nao deixe a volta pela metade.
-- O NUMERO CONFERIDO TAMBEM SE PERDE: depois da volta, um Salvar do Sheet ou o recebimento do comprado (site antigo, ou o novo com a chave desligada) troca tambem o numero CONFERIDO pelo planejado - em CAD ja cortado o
--   estoque muda (comportamento de antes da frente: o Sheet manda as sementes e a 430000 desligada as grava). Nada e apagado por ESTE arquivo, mas guarde a lista ANTES de voltar:
--   supabase/consultas/lossg_conferidos_antes_da_volta.sql (so leitura: loja, produto, item, quantidade conferida x planejada, cortado ou nao). O NOTICE abaixo diz quantos sao.
-- LINHAS NULL QUE JA EXISTEM: ficam NULL (nada foi apagado). O site velho as mostra pre-preenchidas com a necessaria; o portao de envio da 420000 segue exigindo conferencia (enquanto ela viver); e, com a 440000 viva, a baixa
--   de aviamento conta so o numero informado (NULL baixa 0) - com a 440000_down a baixa de CAD cortado voltaria a cair na planejada. Este _down conta essas linhas e avisa por NOTICE (aviamento por linha/grupo, insumo por linha,
--   separando as de CAD ja enviado ao corte) para quem faz a volta decidir o que fazer com elas. Os GRUPOS de aviamento e os insumos seguem o predicado do portao (_explosao_exige_conferencia, 420000): grupo (CAD x aviamento x
--   variante) vazio = TODAS as linhas com a_separar NULL; insumo vazio = quantidade_enviar NULL e nada por tamanho. O numero de LINHAS de aviamento e a contagem simples das linhas com a_separar NULL.
-- CARD AINDA NO DESENVOLVIMENTO COM LINHA VAZIA: um CAD que ja existe de um card que AINDA NAO foi enviado a Explosao (modelos.enviado_cad falso - ex.: par novo salvo no Sheet com a chave ligada) tem linhas NULL; depois da volta
--   o ENVIO nao refaz CAD que ja existe, entao ele chega VAZIO do mesmo jeito (o pre-preenchimento so vale para CAD NOVO). O NOTICE separa essas linhas das que ja estao na Explosao.
-- So catalogo (CREATE OR REPLACE FUNCTION); nenhuma tabela e travada. Qualquer hora, idempotente (com a chave ja desligada nao ha o que parar). Guarda lossg450_down (P0001, ASCII, nada muda): chave ausente ou com texto que nao e nem este nem o da 420000;
--   e a parada de baixa descrita acima.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._explosao_semente_vazia()
--     ANTES  c8ef4d938824285d432d758bc9187618
--     DEPOIS 02c5769aace20e3f71f3a57d4c4f397e
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  v text;
  src text;
  n_para bigint;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._explosao_semente_vazia()')));
  IF v IS NULL THEN
    RAISE EXCEPTION 'lossg450_down: public._explosao_semente_vazia() nao existe - nada a desfazer (a 420000 nao esta aplicada); nada mudou' USING ERRCODE = 'P0001';
  END IF;
  IF v IS DISTINCT FROM '02c5769aace20e3f71f3a57d4c4f397e' AND v IS DISTINCT FROM 'c8ef4d938824285d432d758bc9187618' THEN
    RAISE EXCEPTION 'lossg450_down: a chave _explosao_semente_vazia() com texto inesperado (md5 %) - outra frente mexeu por cima; desfaca-a antes; nada mudou', v USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.lossg450_antes', (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure('public._explosao_semente_vazia()')), true);
  -- a parada da baixa (so quando este _down de fato desliga a chave e a 440000 esta viva: a 440000_down e que muda a baixa; a MESMA conta da guarda (c) dela)
  IF v = '02c5769aace20e3f71f3a57d4c4f397e' AND coalesce(current_setting('app.confirmo_baixa_voltar_450000', true), '') <> 'sim' THEN
    SELECT p.prosrc INTO src FROM pg_proc p WHERE p.oid = to_regprocedure('public._estoque_aviamento_core(uuid)');
    IF src IS NOT NULL AND strpos(src, 'SUM(COALESCE(ca.quantidade_separar, 0))') > 0 THEN
      SELECT count(*) INTO n_para
        FROM public.cad_aviamentos ca JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte
       WHERE ca.aviamento_id IS NOT NULL
         AND COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0);
      IF n_para > 0 THEN
        RAISE EXCEPTION 'lossg450_down: % linha(s) de aviamento de CAD ja cortado (0 digitado ou vazio, com planejada > 0) fariam a 440000_down PARAR e a baixa de estoque mudar sozinha - decida ANTES de voltar o site: (a) aceitar que a baixa volte a ser a planejada ou (b) corrigir os dados com o dono (lista: supabase/consultas/lossg_passo0_linhas.sql; na volta NAO use lossg_manter_estoque.sql). Para seguir, confirme com um SET de SESSAO (nao SET LOCAL): psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_baixa_voltar_450000=''sim''" -f <este arquivo>; a 440000_down pedira a confirmacao dela (app.confirmo_baixa_voltar_440000); nada mudou', n_para USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._explosao_semente_vazia()
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$ SELECT false $function$;

DO $pos$
DECLARE
  n_lin bigint;
  n_lin_c bigint;
  n_grp bigint;
  n_etq bigint;
  n_etq_c bigint;
  n_lin_d bigint;
  n_etq_d bigint;
  c_grp bigint;
  c_grp_c bigint;
  c_etq bigint;
  c_etq_c bigint;
  n_para bigint;
  src text;
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._explosao_semente_vazia()'))) IS DISTINCT FROM 'c8ef4d938824285d432d758bc9187618' THEN
    RAISE EXCEPTION 'lossg450_down_pos: a chave nao voltou ao texto de antes' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure('public._explosao_semente_vazia()')) IS DISTINCT FROM current_setting('app.lossg450_antes', true) THEN
    RAISE EXCEPTION 'lossg450_down_pos: ACL/atributos da chave mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF public._explosao_semente_vazia() IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'lossg450_down_pos: a chave _explosao_semente_vazia() tem de devolver false' USING ERRCODE = 'P0001';
  END IF;
  -- as linhas SEM conferencia (NULL) que continuam no banco (so contagem; nada e apagado nem mudado)
  SELECT count(*) INTO n_lin FROM public.cad_aviamentos ca WHERE ca.aviamento_id IS NOT NULL AND ca.quantidade_separar IS NULL;
  SELECT count(*) INTO n_lin_c FROM public.cad_aviamentos ca JOIN public.cad k ON k.id = ca.cad_id WHERE ca.aviamento_id IS NOT NULL AND ca.quantidade_separar IS NULL AND k.enviado_corte;
  SELECT count(*) INTO n_grp FROM (SELECT 1 FROM public.cad_aviamentos ca WHERE ca.aviamento_id IS NOT NULL GROUP BY ca.cad_id, ca.aviamento_id, ca.variante_aviamento_id HAVING count(ca.quantidade_separar) = 0) g;
  SELECT count(*) INTO n_etq FROM public.cad_etiquetas ce WHERE ce.quantidade_enviar IS NULL AND coalesce(ce.enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb;
  SELECT count(*) INTO n_etq_c FROM public.cad_etiquetas ce JOIN public.cad k ON k.id = ce.cad_id WHERE ce.quantidade_enviar IS NULL AND coalesce(ce.enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb AND k.enviado_corte;
  -- as que estao em card que AINDA NAO foi enviado a Explosao (modelos.enviado_cad falso): o envio nao refaz CAD que ja existe
  SELECT count(*) INTO n_lin_d FROM public.cad_aviamentos ca JOIN public.cad k ON k.id = ca.cad_id JOIN public.modelos m ON m.id = k.modelo_id
   WHERE ca.aviamento_id IS NOT NULL AND ca.quantidade_separar IS NULL AND NOT coalesce(m.enviado_cad, false);
  SELECT count(*) INTO n_etq_d FROM public.cad_etiquetas ce JOIN public.cad k ON k.id = ce.cad_id JOIN public.modelos m ON m.id = k.modelo_id
   WHERE ce.quantidade_enviar IS NULL AND coalesce(ce.enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb AND NOT coalesce(m.enviado_cad, false);
  -- o que esta CONFERIDO (numero ou 0 digitado) e fica exposto: um Salvar do Sheet/recebimento troca pelo planejado (so contagem)
  SELECT count(*), count(*) FILTER (WHERE g.cortado) INTO c_grp, c_grp_c
    FROM (SELECT bool_or(k.enviado_corte) AS cortado
            FROM public.cad_aviamentos ca JOIN public.cad k ON k.id = ca.cad_id
           WHERE ca.aviamento_id IS NOT NULL
           GROUP BY ca.cad_id, ca.aviamento_id, ca.variante_aviamento_id
          HAVING count(ca.quantidade_separar) > 0) g;
  SELECT count(*), count(*) FILTER (WHERE k.enviado_corte) INTO c_etq, c_etq_c
    FROM public.cad_etiquetas ce JOIN public.cad k ON k.id = ce.cad_id
   WHERE ce.quantidade_enviar IS NOT NULL OR coalesce(ce.enviar_por_tamanho, '{}'::jsonb) <> '{}'::jsonb;
  RAISE NOTICE 'lossg450_down: chave DESLIGADA - o card NOVO volta a chegar pre-preenchido. Linhas SEM conferencia (NULL) que FICAM, nada foi apagado: aviamento=% linha(s) em % grupo(s) [% em CAD ja cortado], insumo=% linha(s) [% em CAD ja cortado]. O site velho as mostra com a necessaria; com a 440000 viva a baixa de aviamento delas e 0; faca a volta inteira, sem pausa', n_lin, n_grp, n_lin_c, n_etq, n_etq_c;
  RAISE NOTICE 'lossg450_down: card do Desenvolvimento (modelos.enviado_cad falso) com linha vazia: aviamento=% linha(s), insumo=% linha(s) - o CAD ja existe e o envio depois da volta NAO o refaz, entao essas linhas chegam VAZIAS a Explosao mesmo com a chave desligada (o pre-preenchimento so vale para CAD novo)', n_lin_d, n_etq_d;
  RAISE NOTICE 'lossg450_down: CONFERIDO que fica exposto: aviamento=% grupo(s) [% em CAD ja cortado], insumo=% linha(s) [% em CAD ja cortado] - depois da volta um Salvar do Sheet ou o recebimento do comprado troca tambem o numero CONFERIDO pelo planejado (em CAD cortado o estoque muda); guarde a lista com supabase/consultas/lossg_conferidos_antes_da_volta.sql ANTES de usar o site antigo', c_grp, c_grp_c, c_etq, c_etq_c;
  -- a parada da 440000_down (so informativo aqui: se passou pela guarda com N > 0, foi com a confirmacao)
  SELECT p.prosrc INTO src FROM pg_proc p WHERE p.oid = to_regprocedure('public._estoque_aviamento_core(uuid)');
  IF src IS NOT NULL AND strpos(src, 'SUM(COALESCE(ca.quantidade_separar, 0))') > 0 THEN
    SELECT count(*) INTO n_para
      FROM public.cad_aviamentos ca JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte
     WHERE ca.aviamento_id IS NOT NULL
       AND COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0);
    IF n_para > 0 THEN
      RAISE NOTICE 'lossg450_down: a 440000_down vai parar em % linha(s) de aviamento de CAD cortado (a baixa voltaria a ser a planejada); confirme la com SET de SESSAO app.confirmo_baixa_voltar_440000=sim ou corrija os dados antes de voltar o site', n_para;
    END IF;
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
