-- Inverso NEUTRO de 20261229100000_ncm_oito_digitos.sql (so catalogo, SEM trava de tabela, SEM DROP).
-- A funcao do gatilho vira passa-direto (RETURN NEW): nada normaliza, nada valida. Os 3 gatilhos e os comentarios FICAM (inertes) - e o
-- freio de emergencia: roda a qualquer hora, sem tocar auth/storage/realtime. Valores ja gravados (inclusive os normalizados) ficam como estao.
-- GUARDA md5(prosrc): so troca a funcao se ela for a da ida (7a733da1...) ou ja a neutra; qualquer outro texto = outra frente mexeu = RECUSA.
-- Reaplicar a ida (20261229100000) devolve a regra. Idempotente. Funcao ausente = nada a neutralizar.
-- DROP dos gatilhos/funcao: 20261229100000_ncm_oito_digitos_down_drop.sql (SEPARADO, horario calmo; exige a funcao NEUTRA).
-- LIFO: roda DEPOIS do 20261229110000_ncm_oito_digitos_limpeza_down (que usa a porta app.ncm_sistema desta funcao).
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $down$
DECLARE
  v_md5 text;
BEGIN
  IF to_regprocedure('public.fn_ncm_oito_digitos()') IS NULL THEN
    RAISE NOTICE 'ncm_oito_digitos_down: fn_ncm_oito_digitos ausente - nada a neutralizar';
    RETURN;
  END IF;
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = 'public.fn_ncm_oito_digitos()'::regprocedure;
  IF v_md5 = '64fca3dc412ba16b3517bed52c86133c' THEN
    RAISE NOTICE 'ncm_oito_digitos_down: a funcao ja esta neutra - nada a fazer';
    RETURN;
  END IF;
  IF v_md5 <> '7a733da1f98416f22ccafe7a3447e4c2' THEN
    RAISE EXCEPTION 'ncm_oito_digitos_down: fn_ncm_oito_digitos com texto inesperado (md5 %) - nao e a da ida nem a neutra; PARE e leia o texto vivo', v_md5
      USING ERRCODE = 'P0001';
  END IF;
  EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.fn_ncm_oito_digitos()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  -- NEUTRO (_down da 20261229100000): passa direto, sem normalizar nem validar. Reaplicar a ida devolve a regra.
  RETURN NEW;
END
$function$
$sql$;
  REVOKE EXECUTE ON FUNCTION public.fn_ncm_oito_digitos() FROM PUBLIC, anon, authenticated;
END
$down$;

COMMIT;
