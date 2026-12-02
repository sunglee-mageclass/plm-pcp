-- PRECO COMPARTILHADO DO CONJUNTO (Produto Relacionado) - Task 1: tabela conjunto_precos + limpeza de orfao.
-- Plano: .superpowers/sdd/2026-12-02-preco-conjunto-compartilhado/ (task-1-brief.md).
--
-- O conjunto hoje = modelos.conjunto_id (uuid compartilhado; grupo simetrico; SEM entidade propria). Esta migration cria a entidade
-- que guarda o PRECO do conjunto + a defesa contra linha orfa:
--   1) TABELA conjunto_precos (conjunto_id PK, tenant_id, preco, editado). SEM FK: conjunto_id e um valor espalhado em modelos,
--      nao PK de ninguem. Indice em (tenant_id).
--   2) RLS: SO leitura por tenant (policy tenant_select). O cliente (authenticated) tem SELECT e MAIS NADA - tabela nova nasce
--      arwd para authenticated pelo default ACL, entao o REVOKE e obrigatorio AQUI (inv. 9 / S2 / S5). Escrita so por RPC
--      DEFINER (Task 2). anon sem nada.
--   3) set_tenant_id_trg (padrao do projeto; modelo_servico_mo / modelo_variante_fotos).
--   4) GATILHO fn_conjunto_preco_limpa_orfao (AFTER DELETE ROW em modelos, WHEN conjunto_id IS NOT NULL): quando o conjunto ficou
--      com < 2 membros vivos, apaga a linha de conjunto_precos. Cobre exclusao de modelo que NAO passa pelas RPCs do conjunto
--      (as RPCs sao tratadas na Task 2). DEFINER, search_path=public, sem RAISE.
--
-- Trava: CREATE TABLE (nova, 0 linhas) + CREATE TRIGGER em modelos (ShareRowExclusive, ms) + CREATE POLICY (o hook supautils prende
-- ~23 tabelas de auth/storage/realtime ate o COMMIT) -> HORARIO CALMO; 55P03 = nada mudou, rodar de novo. Idempotente.
-- Aplicar: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <arquivo>  (NUNCA \i dentro de BEGIN...ROLLBACK).
-- Volta: supabase/rollback/20261219140000_conjunto_precos_down.sql
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
BEGIN
  IF to_regclass('public.modelos') IS NULL THEN
    RAISE EXCEPTION 'cp_dep: tabela modelos ausente' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name = 'conjunto_id') THEN
    RAISE EXCEPTION 'cp_dep: modelos.conjunto_id ausente' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public.set_tenant_id()') IS NULL THEN
    RAISE EXCEPTION 'cp_dep: helper ausente (get_user_tenant_id/set_tenant_id)' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) TABELA conjunto_precos
-- ======================================================================================================================================
CREATE TABLE IF NOT EXISTS public.conjunto_precos (
  conjunto_id uuid          PRIMARY KEY,                 -- SEM FK: valor espalhado em modelos.conjunto_id
  tenant_id   uuid          NOT NULL,
  preco       numeric(12,2),
  editado     boolean       NOT NULL DEFAULT false,
  created_at  timestamptz   NOT NULL DEFAULT now(),
  updated_at  timestamptz   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conjunto_precos_tenant ON public.conjunto_precos (tenant_id);

-- tenant_id automatico no INSERT (padrao do projeto; roda como DEFINER, resolve pelo JWT; RPC DEFINER da Task 2 pode informar o seu).
CREATE OR REPLACE TRIGGER set_tenant_id_trg BEFORE INSERT ON public.conjunto_precos FOR EACH ROW EXECUTE FUNCTION public.set_tenant_id();

-- ======================================================================================================================================
-- 2) ACL + RLS: o cliente SO le (escrita so por RPC DEFINER - Task 2)
-- ======================================================================================================================================
REVOKE ALL ON public.conjunto_precos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.conjunto_precos TO authenticated;
GRANT ALL ON public.conjunto_precos TO service_role;

ALTER TABLE public.conjunto_precos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_select ON public.conjunto_precos;
CREATE POLICY tenant_select ON public.conjunto_precos FOR SELECT TO authenticated USING (tenant_id = public.get_user_tenant_id());

-- ======================================================================================================================================
-- 3) GATILHO de limpeza de orfao: conjunto com < 2 membros vivos perde a linha de preco
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.fn_conjunto_preco_limpa_orfao()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- AFTER ROW: em DELETE de varias linhas o count ja enxerga TODAS as exclusoes do comando.
  IF OLD.conjunto_id IS NOT NULL
     AND (SELECT count(*) FROM public.modelos WHERE conjunto_id = OLD.conjunto_id) < 2 THEN
    DELETE FROM public.conjunto_precos WHERE conjunto_id = OLD.conjunto_id;
  END IF;
  RETURN NULL;
END;
$function$;

-- Funcao de GATILHO DEFINER: sem EXECUTE para ninguem alem do dono (o gatilho segue disparando - EXECUTE so e conferido no CREATE TRIGGER).
REVOKE EXECUTE ON FUNCTION public.fn_conjunto_preco_limpa_orfao() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_conjunto_preco_limpa_orfao ON public.modelos;
CREATE TRIGGER trg_conjunto_preco_limpa_orfao
  AFTER DELETE ON public.modelos
  FOR EACH ROW
  WHEN (OLD.conjunto_id IS NOT NULL)
  EXECUTE FUNCTION public.fn_conjunto_preco_limpa_orfao();

-- Pos-condicao: o cliente nao escreve; anon nao tem nada.
DO $pos$
BEGIN
  IF has_table_privilege('authenticated', 'public.conjunto_precos', 'INSERT')
     OR has_table_privilege('authenticated', 'public.conjunto_precos', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.conjunto_precos', 'DELETE')
     OR has_table_privilege('authenticated', 'public.conjunto_precos', 'TRUNCATE')
     OR NOT has_table_privilege('authenticated', 'public.conjunto_precos', 'SELECT')
     OR has_table_privilege('anon', 'public.conjunto_precos', 'SELECT') THEN
    RAISE EXCEPTION 'cp_pos: ACL de conjunto_precos fora do esperado' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
