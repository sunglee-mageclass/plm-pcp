-- Inverso de supabase/migrations/20261231150000_e1_derivar_plano.sql (E1 T3: a copia do plano derivada do card + redistribuicao por loja P1 = A).
-- GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b3.py (nunca editar a mao).
-- O que faz: devolve o STUB da T2 em _e1_plano_derivar (md5 876cc3bbc12acc51424be2c70e4169ea; RETURN '[]') e DROPa a _e1_dist_refazer. Nenhum dado, tabela ou coluna: NADA a perder - o que a
-- derivacao ja escreveu na copia do plano (blocos, cores, pc, distribuicao refeita, proporcoes) FICA; sem a derivacao a copia volta a ser escrita so pelo Salvar do Plan. Tecido.
-- Guarda: a derivacao tem de estar no DEPOIS da ida (ou ja no stub = idempotente) e a nova ausente ou no DEPOIS; qualquer outro texto = P0001 e1b3_down, nada muda.
-- Trava: SO catalogo (CREATE OR REPLACE + DROP FUNCTION; nenhuma trava de tabela, nada em auth/storage/realtime). Qualquer hora.
-- ORDEM (LIFO): SITE PRIMEIRO; depois os _down das migrations SEGUINTES da frente (180000 -> 170000 -> 160000); este vem ANTES do _down da 140000 (que recusa enquanto a
-- derivacao nao for o stub).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v_der text := md5(pg_get_functiondef(to_regprocedure('public._e1_plano_derivar(uuid)')));
  v_ref text := md5(pg_get_functiondef(to_regprocedure('public._e1_dist_refazer(jsonb,integer,jsonb,text[],text)')));
BEGIN
  IF v_der IS NULL OR v_der NOT IN ('876cc3bbc12acc51424be2c70e4169ea', '0b729df1669e4cc31be145025bc8856f') THEN
    RAISE EXCEPTION 'e1b3_down: _e1_plano_derivar com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', coalesce(v_der, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  IF v_ref IS NOT NULL AND v_ref <> '1febf8f90b3632f683bd3f660a69b8dc' THEN
    RAISE EXCEPTION 'e1b3_down: _e1_dist_refazer com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', v_ref USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._e1_plano_derivar(_modelo uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- STUB da T2 (E1): a derivacao da COPIA do plano (R5/R6: blocos, cores e pc do card -> plan_tecido_*) entra na T3 (20261231150000_e1_derivar_plano),
  -- que SUBSTITUI este corpo por CREATE OR REPLACE (mesma assinatura e mesmos atributos: DEFINER, search_path=public, EXECUTE so service_role).
  -- Ate la nao ha o que derivar: devolve a lista vazia de avisos. Quem chama: _e1_grade_gravar (no fim) e os 3 cores de BOM (no fim do Salvar).
  RETURN '[]'::jsonb;
END
$function$;

DROP FUNCTION IF EXISTS public._e1_dist_refazer(jsonb,integer,jsonb,text[],text);

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._e1_plano_derivar(uuid)'))) IS DISTINCT FROM '876cc3bbc12acc51424be2c70e4169ea' THEN
    RAISE EXCEPTION 'e1b3_down: pos-condicao falhou (_e1_plano_derivar nao voltou ao stub %)', '876cc3bbc12acc51424be2c70e4169ea' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.oid = to_regprocedure('public._e1_plano_derivar(uuid)')
       AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]
       AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']
  ) THEN
    RAISE EXCEPTION 'e1b3_down: ACL/atributos de _e1_plano_derivar mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._e1_dist_refazer(jsonb,integer,jsonb,text[],text)') IS NOT NULL THEN
    RAISE EXCEPTION 'e1b3_down: pos-condicao falhou (a _e1_dist_refazer ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
