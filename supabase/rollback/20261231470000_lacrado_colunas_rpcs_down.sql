-- Volta da 20261231470000_lacrado_colunas_rpcs (Lacrado: Fechar/Reabrir por RPC). NAO apaga dado nem coluna:
--   * fn_lacrado_so_rpc vira PASSA-DIRETO (CREATE OR REPLACE: sem trava de tabela; o gatilho trg_aab_lacrado_so_rpc fica, inerte) - o cabecalho do
--     Sheet antigo e a API voltam a gravar `lacrado` como antes da frente;
--   * as 4 funcoes de RPC (fechar_lacrado, reabrir_lacrado e os 2 _core) sao APAGADAS (wrappers primeiro). DROP FUNCTION nao pega trava em tabela;
--   * as colunas lacrado_em/lacrado_por_nome, o CHECK, os valores e a _lacrado_grade_canon FICAM (o _down_drop, opcional e DEPOIS, apaga tudo).
-- Ordem LIFO: SITE -> 20261231500000_down -> 20261231490000_down -> 20261231480000_down (FREIO) -> ESTE. Recusa se a trava da grade (480000) ainda
-- estiver viva (sem as RPCs nao haveria como reabrir um card lacrado). Guarda de texto: cada funcao tem de estar AUSENTE ou no texto desta frente (ou,
-- o gatilho, no neutro); texto estranho = P0001 'lacrado470_down: ...' e NADA muda. Idempotente (2a vez = no-op).
-- Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza). Qualquer hora (so catalogo).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.fechar_lacrado(uuid,integer)',        'e276830b3ade04dd6a18d015e06bd767',  NULL::text),
      ('public.reabrir_lacrado(uuid)',               '90c406a80a3dec09778da40c6429c590', NULL::text),
      ('public._fechar_lacrado_core(uuid,integer)',  '5a04984cfe186a004187b6fab3606fd4',   NULL::text),
      ('public._reabrir_lacrado_core(uuid)',         'f2264de02d78e2f97f0bde818ef93ba2',   NULL::text),
      ('public.fn_lacrado_so_rpc()',                 '77cf7c8fc6649cddcabb3f873b834893',     '422b23590a87790f6a68e1c56ee8dbd2')
    ) AS x(sig, depois, neutro) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v <> r.depois AND v IS DISTINCT FROM r.neutro THEN
        RAISE EXCEPTION 'lacrado470_down: % com texto desconhecido (md5 %) - nada foi mudado', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
              WHERE NOT t.tgisinternal AND t.tgname LIKE 'trg\_aab\_lacrado\_%' AND t.tgname <> 'trg_aab_lacrado_so_rpc'
                AND p.prosrc LIKE '%lacrado_grade_travada%') THEN
    RAISE EXCEPTION 'lacrado470_down: rode o 20261231480000_lacrado_trava_grade_down (FREIO) antes - a trava da grade segue viva e sem as RPCs nao haveria como reabrir um card' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- gatilho NEUTRO (so se a funcao existe: depois do _down_drop ela nao existe e nao deve renascer)
DO $neutro$
BEGIN
  IF to_regprocedure('public.fn_lacrado_so_rpc()') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.fn_lacrado_so_rpc()
     RETURNS trigger
     LANGUAGE plpgsql
     SET search_path TO 'public'
    AS $function$
BEGIN
  RETURN NEW;
END;
$function$;
    REVOKE EXECUTE ON FUNCTION public.fn_lacrado_so_rpc() FROM PUBLIC, anon, authenticated;
  END IF;
END
$neutro$;

DROP FUNCTION IF EXISTS public.fechar_lacrado(uuid, integer);
DROP FUNCTION IF EXISTS public.reabrir_lacrado(uuid);
DROP FUNCTION IF EXISTS public._fechar_lacrado_core(uuid, integer);
DROP FUNCTION IF EXISTS public._reabrir_lacrado_core(uuid);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
               AND proname IN ('fechar_lacrado', 'reabrir_lacrado', '_fechar_lacrado_core', '_reabrir_lacrado_core')) THEN
    RAISE EXCEPTION 'lacrado470_down_pos: alguma funcao de RPC ainda existe' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_lacrado_so_rpc()') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public.fn_lacrado_so_rpc()'))) <> '422b23590a87790f6a68e1c56ee8dbd2' THEN
    RAISE EXCEPTION 'lacrado470_down_pos: fn_lacrado_so_rpc nao ficou neutra' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
