-- Inverso de supabase/migrations/20261231995700_obrig_portas_criacao.sql: devolve salvar_modelo_servico_mo, salvar_modelo_bom e salvar_colaboradores_iniciais ao texto de ANTES (md5 abaixo; o da S3c nas duas primeiras)
-- e deixa as 3 portas de criacao RECUSANDO SEMPRE com P0001 porta_inicial_indisponivel (a tela do deploy revertido nao as chama; so as apaga o _down_drop, opcional e em horario calmo).
-- Esta volta tem de sair ANTES do _down_drop da 995000 (que so apaga os helpers quando nenhuma funcao os cita) e DEPOIS de qualquer mudanca que cite estas funcoes.
-- Idempotente: aceita o texto DEPOIS da 995700 ou o ANTES (2x = no-op); outro texto = P0001 obrig9957_down, nada muda. As portas so sao trocadas se existirem (depois do _down_drop elas nao voltam).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public.salvar_modelo_servico_mo(uuid,jsonb)
--       ANTES  3afb7fd75fdf4c8e12751d804b2861b1
--       DEPOIS 156375dc6288bb853c49b7cb18db186d
--   public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)
--       ANTES  42d05bcf0f41a517ab73c7beb37d5c99
--       DEPOIS 9825a7744752b819808c8a011685faf4
--   public.salvar_colaboradores_iniciais(uuid,jsonb)
--       ANTES  b4c4971b9e0090994641704b34316b6c
--       DEPOIS 3a0452f78b6159cbb3cd0975d7d39fcd
--   public.salvar_modelo_servico_mo_inicial(uuid,jsonb) (nova)
--       DEPOIS fab4b221a929aa5f925a1ea9f4411c12
--       RECUSA (texto do _down) 52d4f02992d642aba54705dd41cf0efe
--   public.salvar_grade_revenda_inicial(uuid,jsonb,integer) (nova)
--       DEPOIS e288b9b549717f266ed564c245dc97e1
--       RECUSA (texto do _down) c960ed0c1e7f29ba9d00b32850d5327c
--   public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb) (nova)
--       DEPOIS d1c4b35c711e6953de7d50ae7ab40075
--       RECUSA (texto do _down) 871541004051bad1cbee688e68635f86
-- =============================================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public.salvar_modelo_servico_mo(uuid,jsonb)', '3afb7fd75fdf4c8e12751d804b2861b1', '156375dc6288bb853c49b7cb18db186d'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '42d05bcf0f41a517ab73c7beb37d5c99', '9825a7744752b819808c8a011685faf4'),
      ('public.salvar_colaboradores_iniciais(uuid,jsonb)', 'b4c4971b9e0090994641704b34316b6c', '3a0452f78b6159cbb3cd0975d7d39fcd')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
        RAISE EXCEPTION 'obrig9957_down: % com texto inesperado (md5 %) - outra mudanca por cima; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  FOR r IN SELECT x.sig, x.depois, x.recusa FROM (VALUES
      ('public.salvar_modelo_servico_mo_inicial(uuid,jsonb)', 'fab4b221a929aa5f925a1ea9f4411c12', '52d4f02992d642aba54705dd41cf0efe'),
      ('public.salvar_grade_revenda_inicial(uuid,jsonb,integer)', 'e288b9b549717f266ed564c245dc97e1', 'c960ed0c1e7f29ba9d00b32850d5327c'),
      ('public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'd1c4b35c711e6953de7d50ae7ab40075', '871541004051bad1cbee688e68635f86')
    ) AS x(sig, depois, recusa) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.recusa THEN
        RAISE EXCEPTION 'obrig9957_down: % com texto inesperado (md5 %) - outra mudanca por cima; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- public.salvar_modelo_servico_mo(uuid,jsonb)
CREATE OR REPLACE FUNCTION public.salvar_modelo_servico_mo(_modelo_id uuid, _linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  -- [seg s3c] (Reforco de seguranca S3c, P-244 = B) VALORES de mao de obra: so quem EDITA o Planejamento E ve custos
  -- (_pode_ver_custos). Quem so edita o Desenvolvimento ou o card do Produto Acabado/Importado nao muda valor (os precos sao
  -- dados sensiveis). Aprovar/reprovar segue em aprovar_servico_mo (producao_servico_aprovacao, inv. 12).
  IF NOT (public.user_can_edit('criacao_planejamento') AND public._pode_ver_custos()) THEN
    RAISE EXCEPTION 'mao_obra_sem_permissao: editar criacao_planejamento e ver custos' USING ERRCODE = '42501';
  END IF;
  PERFORM public._salvar_modelo_servico_mo_core(_modelo_id, _linhas);
END $function$;

-- public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)
CREATE OR REPLACE FUNCTION public.salvar_modelo_bom(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501'; END IF;
  -- [seg s3c] permissao de PAGINA no servidor (Reforco de seguranca S3c, P-231 = D2 A; M1): exige EDITAR criacao_desenvolvimento.
  -- Excecao do BOM INICIAL (card novo e Duplicar do Planejamento): modelo SEM nenhuma linha em modelo_tecidos/modelo_aviamentos
  -- tambem aceita criacao_planejamento.
  IF EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
     OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id) THEN
    PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
  ELSE
    PERFORM public._seg_exige_pagina('criacao_desenvolvimento', 'criacao_planejamento');
  END IF;
  PERFORM public._salvar_modelo_bom_core(_modelo_id, _tecidos, _aviamentos, _grades, _rev_base);
END $function$;

-- public.salvar_colaboradores_iniciais(uuid,jsonb)
CREATE OR REPLACE FUNCTION public.salvar_colaboradores_iniciais(_modelo_id uuid, _linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado: login' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  -- posse do card, validacao e gravacao ficam no _core (mesmo caminho do Salvar do card)
  PERFORM public._salvar_modelo_colaboradores_core(_modelo_id, _linhas);
END
$function$;

-- as 3 portas novas viram um texto que recusa sempre (a tela do deploy revertido nao as chama); so se existirem: o _down_drop as apaga
DO $stubdo$ BEGIN IF to_regprocedure('public.salvar_modelo_servico_mo_inicial(uuid,jsonb)') IS NOT NULL THEN EXECUTE $stubq$CREATE OR REPLACE FUNCTION public.salvar_modelo_servico_mo_inicial(_modelo_id uuid, _linhas jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $stub$ BEGIN RAISE EXCEPTION 'porta_inicial_indisponivel' USING ERRCODE = 'P0001'; END $stub$$stubq$; END IF; END $stubdo$;
DO $stubdo$ BEGIN IF to_regprocedure('public.salvar_grade_revenda_inicial(uuid,jsonb,integer)') IS NOT NULL THEN EXECUTE $stubq$CREATE OR REPLACE FUNCTION public.salvar_grade_revenda_inicial(_modelo_id uuid, _grades jsonb, _rev_base integer DEFAULT NULL::integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $stub$ BEGIN RAISE EXCEPTION 'porta_inicial_indisponivel' USING ERRCODE = 'P0001'; END $stub$$stubq$; END IF; END $stubdo$;
DO $stubdo$ BEGIN IF to_regprocedure('public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)') IS NOT NULL THEN EXECUTE $stubq$CREATE OR REPLACE FUNCTION public.salvar_card_planejamento_inicial(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb DEFAULT NULL::jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $stub$ BEGIN RAISE EXCEPTION 'porta_inicial_indisponivel' USING ERRCODE = 'P0001'; END $stub$$stubq$; END IF; END $stubdo$;

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT x.sig, x.antes FROM (VALUES
      ('public.salvar_modelo_servico_mo(uuid,jsonb)', '3afb7fd75fdf4c8e12751d804b2861b1'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '42d05bcf0f41a517ab73c7beb37d5c99'),
      ('public.salvar_colaboradores_iniciais(uuid,jsonb)', 'b4c4971b9e0090994641704b34316b6c')
    ) AS x(sig, antes) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'obrig9957_down_pos: % nao voltou ao texto de antes', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

COMMIT;
