-- Inverso de supabase/migrations/20261231990000_mural_adesivo_tamanho.sql (Mural: tamanho do adesivo).
-- O que faz: APAGA as 2 funcoes da ida (mural_redimensionar_adesivo e o _core dela), o CHECK `mural_adesivos_tamanho_valido` e as 2 colunas `largura` e `altura` de mural_adesivos. A tabela, as linhas, os gatilhos, a RLS, o
--   Realtime e as 12 funcoes da 950000 ficam EXATAMENTE como estavam (o mural_salvar_adesivo nao e tocado). NAO ha texto neutro: a ida nao muda nenhuma funcao que ja existia.
--   ATENCAO ao dado: os tamanhos ja gravados (largura e altura de adesivos que alguem redimensionou) SE PERDEM e os adesivos voltam ao tamanho padrao da tela; o resto do adesivo (texto, cor, posicao, autor) nao muda. O arquivo avisa
--   com um NOTICE quantos adesivos tinham tamanho. Nao ha como recuperar: se for preciso guardar, copie as 3 colunas (id, largura, altura) antes.
-- Guarda: cada funcao da ida tem de estar ausente ou no texto DEPOIS dela (md5); outro texto = recusa (outra frente mexeu). Idempotente: com tudo ja desfeito (ou com a tabela ausente) nao faz nada.
-- Trava: ALTER TABLE ... DROP COLUMN e DROP CONSTRAINT = ACCESS EXCLUSIVE em mural_adesivos ate o COMMIT (tabela pequena; DROP COLUMN so mexe no catalogo); lock_timeout 1500ms: 55P03 = nada mudou, rodar de novo.
--   Nada em tenants/colecoes/colecao_subcolecoes nem em auth/storage/realtime. Qualquer hora; de preferencia calma.
-- Ordem (LIFO): SITE primeiro (a alca chama a RPC e o quadro le as colunas; site novo + banco voltado = a alca da erro e a leitura do quadro falha), depois ESTE arquivo, depois o inverso da 980000, o da 970000, o da 960000, o da 950000 e
--   por ultimo o da 940000. Com esta viva o _down_drop da 950000 RECUSA (o _core daqui usa mural_adesivos): rode este antes.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  n bigint;
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)', 'c0515e8658e9010fff9ba1fcebc35a9e'),
      ('public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)', '5c12cd699ecf4e1128d49886f6567b3c')
    ) AS f(sig, depois)
  LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v <> r.depois THEN
        RAISE EXCEPTION 'mural_tamanho_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- o que se perde: quantos adesivos tem tamanho gravado
  IF to_regclass('public.mural_adesivos') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns c
                                                                   WHERE c.table_schema = 'public' AND c.table_name = 'mural_adesivos' AND c.column_name = 'largura') THEN
    EXECUTE 'SELECT count(*) FROM public.mural_adesivos WHERE largura IS NOT NULL OR altura IS NOT NULL' INTO n;
    IF n > 0 THEN
      RAISE NOTICE 'mural_tamanho_down: % adesivo(s) com tamanho gravado voltam ao tamanho padrao (largura e altura serao apagadas)', n;
    END IF;
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public.mural_redimensionar_adesivo(uuid, numeric, numeric, integer);
DROP FUNCTION IF EXISTS public._mural_redimensionar_adesivo_core(uuid, uuid, numeric, numeric, integer);

DO $col$
BEGIN
  IF to_regclass('public.mural_adesivos') IS NOT NULL THEN
    ALTER TABLE public.mural_adesivos DROP CONSTRAINT IF EXISTS mural_adesivos_tamanho_valido;
    ALTER TABLE public.mural_adesivos DROP COLUMN IF EXISTS largura, DROP COLUMN IF EXISTS altura;
  END IF;
END
$col$;

DO $pos$
BEGIN
  IF to_regprocedure('public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)') IS NOT NULL
     OR to_regprocedure('public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'mural_adesivos' AND c.column_name IN ('largura', 'altura'))
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conname = 'mural_adesivos_tamanho_valido') THEN
    RAISE EXCEPTION 'mural_tamanho_down: pos-condicao falhou (funcao, coluna ou CHECK do tamanho ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
