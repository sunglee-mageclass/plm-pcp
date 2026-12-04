-- Volta do MARKUP AVANCADO - Task 2: DROP das RPCs/helpers + DROP das tabelas markup_arquitetura e markup_faixas. Idempotente.
-- Cabecalho LIFO: aditiva (objetos novos), entao NAO exige desfazer nada ANTES; rodar com o SITE ja voltado e DEPOIS dos inversos
-- de tasks posteriores que escrevam nestas tabelas (se houver).
-- As arquiteturas de markup gravadas SE PERDEM com o DROP TABLE (nao ha outro lugar onde morem) -> GUC de confirmacao
-- `app.confirmo_apagar_markup_arquitetura='sim'`.
-- DROP TABLE com policy: HORARIO CALMO (o hook supautils pode prender auth/storage ate o COMMIT).
-- Aplicar: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <arquivo>
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
BEGIN
  IF current_setting('app.confirmo_apagar_markup_arquitetura', true) IS DISTINCT FROM 'sim' THEN
    RAISE EXCEPTION 'ma_down: apaga dados de markup. Rode com SET LOCAL app.confirmo_apagar_markup_arquitetura=''sim''' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public.markup_arquitetura_salvar(text, uuid, uuid, uuid, uuid, numeric[], jsonb);
DROP FUNCTION IF EXISTS public._markup_arquitetura_salvar_core(uuid, text, uuid, uuid, uuid, uuid, numeric[], jsonb);
DROP FUNCTION IF EXISTS public._markup_valida_escopo(text, uuid, uuid, uuid, uuid);

DROP TABLE IF EXISTS public.markup_arquitetura;
DROP TABLE IF EXISTS public.markup_faixas;

COMMIT;
