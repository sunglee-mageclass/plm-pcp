-- E2: GRADE DO PRODUTO ACABADO/IMPORTADO <-> CARD EM MAO DUPLA (Deploy E, parte d) - Tarefa 5: aposentar o Aplicar ao modelo do Produto Acabado no banco (20261231999750).
-- GERADA por .superpowers/sdd/2026-12-26-grade-pa-pi/mig/gerar-e2.mjs (alvo 750) a partir do texto VIVO (pg_get_functiondef) da copia - NUNCA editar os corpos a mao (mude o gerador e gere de novo).
-- O QUE FAZ: nenhuma funcao nova; 1 funcao REDEFINIDA (texto vivo + troca exata):
--   (sem funcoes novas)
--   Aposentar o "Aplicar ao modelo" do Produto Acabado: `_aplicar_produto_ao_modelo_core(uuid)` passa a SO recusar (P0001 'aplicar_ao_modelo_aposentado', para qualquer usuario, super admin inclusive); antes ele APAGAVA e refazia
--     a grade do card a partir do produto sem olhar pedido (OC) nem Explosao. Agora o espelho produto -> card e card -> produto -> OC e automatico (999720, 999730 e 999740).
--   O wrapper `aplicar_produto_ao_modelo(uuid)` NAO muda: mantem os portoes de hoje (modulo ligado, permissao de pagina; sem login = a recusa de login) e so entao chama o nucleo, que recusa. Nada grava, nada vai para a Auditoria.
--   A funcao FICA (aposentada): o DROP e da faxina. A tela que chama o menu 'Aplicar ao modelo' sai na Tarefa 11. Nao cria objeto: nao ha `_down_drop`.
-- TRAVAS / JANELA: so CREATE OR REPLACE FUNCTION (sem trava de tabela). Qualquer horario; banco ANTES do site. Aceita cada funcao redefinida no ANTES ou no DEPOIS (idempotente).
-- VOLTA: supabase/rollback/20261231999750_e2_aplicar_aposentado_down.sql (FREIO: devolve o texto de ANTES; a funcao fica, aposentada: so a faxina a apaga); sem _down_drop (nada novo a apagar). LIFO: antes da 999740_down, da 999730_down, da 999720_down e da 999710_down
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public._aplicar_produto_ao_modelo_core(uuid)
--     ANTES  24c3488391ac79b8d9646517eaf97b44
--     DEPOIS e390be31844a06aa20e3ea92f2710567

-- =======================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  f record;
  v text;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_produto_do_card(uuid)', 'fb670e69d4b8a7079b936f185d25486a'),
      ('public._grade_comprado_dono(text,uuid)', '03b53cc325a82bf94da070af5671e03c'),
      ('public._grade_comprado_canon(jsonb)', 'b1c2a7b7b49f1c7a941891ac90952ecf'),
      ('public._grade_comprado_prop_canon(jsonb)', '838f25850400f0ea7c4d94a02ff1abf2'),
      ('public._grade_comprado_confere(uuid,jsonb,jsonb)', 'cba41b826c1d5519f3c86dcfe2c94ecc'),
      ('public._grade_comprado_linhas_do_produto(text,uuid)', '37ca44a6ed631d7598e4f21dfca7d119'),
      ('public._grade_comprado_travar(uuid[],text,uuid[])', '94c7861e896800225a44483c124ff6ba'),
      ('public._grade_comprado_explosao_difere(uuid)', '2cde629e74fe8d25b60e4ed52dda5241'),
      ('public._grade_comprado_diff(jsonb,jsonb)', 'f41be9c8af4c7209661a60226446bfe0'),
      ('public._grade_comprado_explosao(uuid,boolean)', '0e06df5333b68377e205775fa483e816'),
      ('public._grade_comprado_produto_foto(text,uuid)', 'def694a70e25f99b725d0b0aed52456f'),
      ('public._grade_comprado_exige_livre(text,uuid)', '29d0737fedaa4351c6fd3eed26edb36e'),
      ('public._grade_comprado_produto_para_card(text,uuid,text)', 'fd1b674f89ded2afbb654f0dae6990ce'),
      ('public._grade_comprado_foto_card(uuid)', 'f7af90656d38a82c34c4bbd13edebf6f'),
      ('public._grade_comprado_estado_card(uuid)', '04929fd020a551c9c232596734d2f885'),
      ('public._grade_comprado_travar_card(uuid)', 'e091c270bb729a698c24cde9974e579f'),
      ('public._grade_comprado_card_para_produto(uuid,jsonb,text,boolean)', '7fa5019d199f99eebf0016539469293e'),
      ('public._grade_comprado_item_foto(jsonb,jsonb,jsonb,integer)', 'cf597db25b1ef389e88c6a3696430953'),
      ('public._grade_comprado_oc_para_produto(text,uuid,text,boolean)', '223211bef9699d6afc3d2e229e908a12')) AS t(sig, md5) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9975_dep: % com md5 inesperado (%) - aplique antes a 999710', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public._e1_grade_gravar(uuid,jsonb,jsonb,text)') IS NULL OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'e2g9975_dep: gravacao unica da grade ou registro de auditoria ausente' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public._aplicar_produto_ao_modelo_core(uuid)', '24c3488391ac79b8d9646517eaf97b44', 'e390be31844a06aa20e3ea92f2710567')) AS t(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS NULL OR v NOT IN (f.antes, f.depois) THEN
      RAISE EXCEPTION 'e2g9975_fn: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- a ACL das funcoes redefinidas (wrappers com EXECUTE para authenticated; nucleos sem) tem de sair igual: foto de antes
  PERFORM set_config('e2g9975.acl', coalesce((SELECT string_agg(x.sig || '=' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(x.sig)), ''), E'\n' ORDER BY x.sig)
         FROM (VALUES
      ('public._aplicar_produto_ao_modelo_core(uuid)')) AS x(sig)), ''), true);
END
$guarda$;

CREATE OR REPLACE FUNCTION public._aplicar_produto_ao_modelo_core(_produto_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- aposentado (E2): o espelho entre o produto e o card agora e automatico a cada Salvar, respeitando pedido, recebimento e Explosao; refazer a grade do card a partir do produto nao existe mais.
  raise exception 'aplicar_ao_modelo_aposentado' using errcode = 'P0001';
end;
$function$;

-- Pos-condicao: md5 de cada funcao, ACL das redefinidas igual a de antes, novas DEFINER com search_path = public e EXECUTE fechado para PUBLIC, anon e authenticated (inv. 9)
DO $pos$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._aplicar_produto_ao_modelo_core(uuid)', 'e390be31844a06aa20e3ea92f2710567')) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9975_pos: % nao ficou no texto esperado', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF coalesce((SELECT string_agg(x.sig || '=' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(x.sig)), ''), E'\n' ORDER BY x.sig)
         FROM (VALUES
      ('public._aplicar_produto_ao_modelo_core(uuid)')) AS x(sig)), '') IS DISTINCT FROM coalesce(current_setting('e2g9975.acl', true), '') THEN
    RAISE EXCEPTION 'e2g9975_pos: a ACL das funcoes redefinidas mudou' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
