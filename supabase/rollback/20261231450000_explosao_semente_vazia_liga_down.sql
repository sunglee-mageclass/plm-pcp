-- Inverso de supabase/migrations/20261231450000_explosao_semente_vazia_liga.sql: DESLIGA a chave public._explosao_semente_vazia() (`SELECT true` -> `SELECT false`, o texto EXATO da 420000, md5 c8ef4d93...).
-- Daqui para a frente o card volta a chegar PRE-PREENCHIDO a Explosao (a planejada vira "a separar", como antes da frente). NAO apaga nem muda NENHUM dado.
-- PRIMEIRO FREIO: a volta comeca por aqui. Sem guarda de dependencia (a 430000/440000 podem estar como estiverem): so aceita a chave no texto DEPOIS (esta migration) ou no ANTES (idempotente).
-- ORDEM DE VOLTA (LIFO): 450000_down (este) -> SITE -> 440000_down -> 430000_down -> 420000_down -> 410000_down -> 400000_down. Com a chave ligada os _down da 420000/430000/440000 recusam: este vem sempre antes.
-- ⚠ FACA A VOLTA INTEIRA, SEM PAUSA: depois deste _down e do SITE antigo no ar, enquanto a 430000/440000 ainda estiverem vivas, o site antigo nao salva a Explosao em card com linha vazia
--   (explosao_versao_antiga: ele manda numero em linha NULL) e um Salvar do Sheet troca o vazio pela planejada (a 430000 desligada grava o que a tela manda). Nao deixe a volta pela metade.
-- LINHAS NULL QUE JA EXISTEM: ficam NULL (nada foi apagado). O site velho as mostra pre-preenchidas com a necessaria; o portao de envio da 420000 segue exigindo conferencia (enquanto ela viver); e, com a 440000 viva, a baixa
--   de aviamento conta so o numero informado (NULL baixa 0) - com a 440000_down a baixa de CAD cortado voltaria a cair na planejada. Este _down conta essas linhas e avisa por NOTICE (aviamento por linha/grupo, insumo por linha,
--   separando as de CAD ja enviado ao corte) para quem faz a volta decidir o que fazer com elas. Os GRUPOS de aviamento e os insumos seguem o predicado do portao (_explosao_exige_conferencia, 420000): grupo (CAD x aviamento x
--   variante) vazio = TODAS as linhas com a_separar NULL; insumo vazio = quantidade_enviar NULL e nada por tamanho. O numero de LINHAS de aviamento e a contagem simples das linhas com a_separar NULL.
-- So catalogo (CREATE OR REPLACE FUNCTION); nenhuma tabela e travada. Qualquer hora, idempotente. Guarda lossg450_down (P0001, ASCII, nada muda): chave ausente ou com texto que nao e nem este nem o da 420000.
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
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._explosao_semente_vazia()')));
  IF v IS NULL THEN
    RAISE EXCEPTION 'lossg450_down: public._explosao_semente_vazia() nao existe - nada a desfazer (a 420000 nao esta aplicada); nada mudou' USING ERRCODE = 'P0001';
  END IF;
  IF v IS DISTINCT FROM '02c5769aace20e3f71f3a57d4c4f397e' AND v IS DISTINCT FROM 'c8ef4d938824285d432d758bc9187618' THEN
    RAISE EXCEPTION 'lossg450_down: a chave _explosao_semente_vazia() com texto inesperado (md5 %) - outra frente mexeu por cima; desfaca-a antes; nada mudou', v USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.lossg450_antes', (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure('public._explosao_semente_vazia()')), true);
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
  RAISE NOTICE 'lossg450_down: chave DESLIGADA - o card volta a chegar pre-preenchido. Linhas SEM conferencia (NULL) que FICAM, nada foi apagado: aviamento=% linha(s) em % grupo(s) [% em CAD ja cortado], insumo=% linha(s) [% em CAD ja cortado]. O site velho as mostra com a necessaria; com a 440000 viva a baixa de aviamento delas e 0; faca a volta inteira, sem pausa', n_lin, n_grp, n_lin_c, n_etq, n_etq_c;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
