-- Shooting por COR, Task 1 (BANCO). Coluna controle_qualidade.shooting_variantes + backfill + gatilho de SINCRONIA com a legada
-- fotografado_variantes. Spec: docs/superpowers/specs/2026-11-26-shooting-planejamento-design.md s4a; ledger Ruling R1/R2.
--   1. ALTER TABLE controle_qualidade ADD COLUMN IF NOT EXISTS shooting_variantes jsonb NOT NULL DEFAULT '{}': aditiva (default constante =
--      so catalogo). Forma: { "<ordem>": {"foto": true|false, "data": "yyyy-mm-dd"} } (so ordem com foto true OU data). FONTE DA VERDADE.
--      SEM grant de UPDATE ao cliente (so a RPC DEFINER shooting_definir, Task 2, escreve; o cliente segue gravando fotografado_variantes
--      pelo grant por coluna existente + trava de pagina producao_lancamentos).
--   2. Backfill idempotente: CQ com fotografado_variantes <> '{}' e shooting_variantes ainda '{}' recebe {ordem:{foto:true}} por ordem true.
--      Roda ANTES de o gatilho existir; reaplicar nao muda nada (so preenche onde ainda vazio).
--   3. fn_cq_shooting_sync + trg_zz_shooting_sync (BEFORE INSERT OR UPDATE, roda POR ULTIMO: 'zz' > trg_aaa_seg_pagina/trg_colab_rev/...).
--      Regra BIDIRECIONAL (para qualquer escritor; fotografado_variantes NAO e dropada, Ruling R2):
--        A) shooting_variantes mudou (ou INSERT com ela nao vazia) -> fotografado_variantes := {ordem:true | shooting_variantes[ordem].foto = true}.
--           Vence quando as duas mudam no mesmo comando.
--        B) senao, fotografado_variantes mudou (motor de CQ / Lancamentos / cliente) -> shooting_variantes := por ordem, foto = (fotografado[ordem]
--           = true) e data = a data JA gravada em OLD.shooting_variantes[ordem] (preservada); a ordem so fica se foto true OU data nao nula
--           (data sem foto permanece como {foto:false,data}).
--      Ordem vs a TRAVA: trg_aaa_seg_pagina (BEFORE, 1a) compara NEW x OLD de fotografado_variantes ANTES deste gatilho ajustar NEW: escrita direta
--      do cliente em fotografado_variantes = comportamento de sempre (exige producao_lancamentos); escrita em shooting_variantes (RPC DEFINER) ve a
--      legada ainda inalterada e nao dispara a trava (que so morde authenticated/anon). Gatilho so ajusta NEW no MESMO comando: sem UPDATE
--      proprio, sem recursao. Funcao de gatilho: INVOKER, EXECUTE revogado de PUBLIC/anon/authenticated (EXECUTE so e conferido no CREATE TRIGGER).
--   4. NOTIFY pgrst.
-- Trava: AccessExclusive de ms em controle_qualidade (ADD COLUMN) e ShareRowExclusive (CREATE TRIGGER), com lock_timeout; 55P03/40P01 = nada mudou,
-- rodar de novo em horario calmo. Idempotente. Banco ANTES do site. Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i em txn de teste.
-- Volta: supabase/rollback/20261216150000_shooting_variantes_down.sql (tira gatilho+funcao; a coluna FICA).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE public.controle_qualidade ADD COLUMN IF NOT EXISTS shooting_variantes jsonb NOT NULL DEFAULT '{}'::jsonb;
COMMENT ON COLUMN public.controle_qualidade.shooting_variantes IS
  'Shooting por COR (fonte da verdade): {"<ordem>": {"foto": bool, "data": "yyyy-mm-dd"}}. Escrita so por shooting_definir (DEFINER). fotografado_variantes e a projecao sincronizada por trg_zz_shooting_sync.';

-- Backfill (idempotente: so onde ainda vazio).
UPDATE public.controle_qualidade cq
   SET shooting_variantes = (
         SELECT coalesce(jsonb_object_agg(e.key, jsonb_build_object('foto', true)), '{}'::jsonb)
           FROM jsonb_each(cq.fotografado_variantes) e
          WHERE e.value = 'true'::jsonb)
 WHERE cq.fotografado_variantes IS NOT NULL
   AND cq.fotografado_variantes <> '{}'::jsonb
   AND cq.shooting_variantes = '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.fn_cq_shooting_sync()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_old_sv jsonb;
  v_old_fv jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_old_sv := '{}'::jsonb;
    v_old_fv := '{}'::jsonb;
  ELSE
    v_old_sv := OLD.shooting_variantes;
    v_old_fv := OLD.fotografado_variantes;
  END IF;

  IF NEW.shooting_variantes IS DISTINCT FROM v_old_sv THEN
    -- A) fonte -> projecao: so as ordens com foto true
    NEW.fotografado_variantes := (
      SELECT coalesce(jsonb_object_agg(e.key, 'true'::jsonb), '{}'::jsonb)
        FROM jsonb_each(NEW.shooting_variantes) e
       WHERE e.value -> 'foto' = 'true'::jsonb);
  ELSIF NEW.fotografado_variantes IS DISTINCT FROM v_old_fv THEN
    -- B) escritor legado gravou a foto direto -> foto vem dele, data preservada do estado anterior
    NEW.shooting_variantes := (
      SELECT coalesce(jsonb_object_agg(x.k,
               CASE WHEN x.d IS NULL OR x.d = 'null'::jsonb
                    THEN jsonb_build_object('foto', x.f)
                    ELSE jsonb_build_object('foto', x.f, 'data', x.d) END), '{}'::jsonb)
        FROM (
          SELECT k,
                 coalesce(coalesce(NEW.fotografado_variantes, '{}'::jsonb) -> k = 'true'::jsonb, false) AS f,
                 v_old_sv -> k -> 'data' AS d
            FROM (SELECT jsonb_object_keys(coalesce(NEW.fotografado_variantes, '{}'::jsonb)) AS k
                  UNION
                  SELECT jsonb_object_keys(v_old_sv)) ks
        ) x
       WHERE x.f OR (x.d IS NOT NULL AND x.d <> 'null'::jsonb));
  END IF;
  RETURN NEW;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_cq_shooting_sync() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_zz_shooting_sync ON public.controle_qualidade;
CREATE TRIGGER trg_zz_shooting_sync
  BEFORE INSERT OR UPDATE ON public.controle_qualidade
  FOR EACH ROW EXECUTE FUNCTION public.fn_cq_shooting_sync();

-- Pos-condicoes: coluna, gatilho (ultimo na ordem alfabetica dos BEFORE ROW), ACL da funcao.
DO $pos$
DECLARE v_ultimo text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='controle_qualidade' AND column_name='shooting_variantes') THEN
    RAISE EXCEPTION 'shooting_pos: coluna shooting_variantes ausente' USING ERRCODE = 'P0001';
  END IF;
  SELECT tgname INTO v_ultimo FROM pg_trigger
   WHERE tgrelid = 'public.controle_qualidade'::regclass AND NOT tgisinternal AND (tgtype & 2) > 0 AND (tgtype & 1) > 0
   ORDER BY tgname DESC LIMIT 1;
  IF v_ultimo IS DISTINCT FROM 'trg_zz_shooting_sync' THEN
    RAISE EXCEPTION 'shooting_pos: o gatilho de sincronia nao e o ultimo BEFORE ROW (%)', v_ultimo USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.fn_cq_shooting_sync()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_cq_shooting_sync()', 'EXECUTE') THEN
    RAISE EXCEPTION 'shooting_pos: EXECUTE da funcao do gatilho vazou' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
NOTIFY pgrst, 'reload schema';
