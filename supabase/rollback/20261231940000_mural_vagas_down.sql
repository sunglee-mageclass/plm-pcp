-- Inverso (NEUTRO) de supabase/migrations/20261231940000_mural_vagas.sql (Mural: as vagas).
-- O que faz: as 5 RPCs e os 4 _core viram NEUTROS (assinatura, DEFINER, search_path e ACL preservados): mural_criar_vaga, mural_excluir_vaga, mural_vaga_virar_card e mural_vaga_concluir RECUSAM (P0001
--   'mural_desativado'); mural_vagas_plano devolve [] (a tela do Mural segue abrindo sem vagas do plano). A TABELA public.mural_vagas, as linhas, o gatilho de auditoria, a publicacao do Realtime e o auxiliar
--   _mural_data_lancamento (so leitura) FICAM: quem ja criou vaga nao perde nada e reaplicar a ida volta a funcionar. O DROP e o 20261231940000_mural_vagas_down_drop.sql.
-- Guarda: so roda sobre o DEPOIS da ida (ou sobre o proprio NEUTRO, idempotente); recusa se outra frente mexeu no texto de uma das funcoes. Ida ausente = recusa.
-- Trava: SO catalogo (CREATE OR REPLACE; nenhuma trava de tabela, nada em auth/storage/realtime). Qualquer hora.
-- Ordem (LIFO): SITE primeiro (o Mural chama as RPCs), depois os inversos de 960000 e 950000 (se estiverem vivos), depois este arquivo.
-- Site novo + banco neutro: criar/excluir/virar/concluir dao erro (a tela avisa); as vagas ja criadas continuam lidas (a tabela fica).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_data_lancamento(uuid,uuid,text)', 'fe1fe681acb4239b4c7ebf4f5f4b2e1f', 'fe1fe681acb4239b4c7ebf4f5f4b2e1f'),
      ('public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)', '2812860bdd803b16b487c9e3c3d642e2', '2938f6f5eba7166554d8a99e58934551'),
      ('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)', 'bad18a32841436271b63f4ec08edf1d4', '0c52cfee361b3433594d9dea5ac0b73b'),
      ('public._mural_excluir_vaga_core(uuid)', '82e568da8ccb0654daa217609c70a5df', 'c6febcf845a100d4375dc6da0797b940'),
      ('public.mural_excluir_vaga(uuid)', 'd97c066596cd5f6e0cc3801e98bb0e03', '3ffc97e32b6975fe1c6ab896623d27a8'),
      ('public._mural_vagas_plano_core(uuid,uuid)', 'cbfb3e56437ecc85791bd1ec7529ae3f', 'd95bcfd3f8374e32a73853be7752c993'),
      ('public.mural_vagas_plano(uuid,uuid)', 'a4d0f6175038f8cd0f4b64d03c23be3e', 'd97b94695afa14f61375ac6efb15ca48'),
      ('public._mural_vaga_virar_card_core(uuid,uuid)', 'e977e296e6072f114844987e0476f1fc', 'c0cfebd548b13868cfd1f755fe1f9194'),
      ('public.mural_vaga_virar_card(uuid,uuid)', 'fba6f3deefe5c7809183b31cb13acb49', '6e33540a51fa5adfd1e135b2e583bb34'),
      ('public._mural_vaga_concluir_core(uuid,uuid)', '7c0863f3c9a10750a415df5a4e0ff507', 'e1a12cb40c5e994a1d2265078e43dd39'),
      ('public.mural_vaga_concluir(uuid,uuid)', '525186a0f5e02a0ab814be86f1e34102', 'de2a88c4a7d8b37ded7d5725e02256f9')
    ) AS f(sig, depois, neutro)
  LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'mural_down: % ausente - a ida nao esta aplicada', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v NOT IN (r.depois, r.neutro) THEN
      RAISE EXCEPTION 'mural_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- (1) os 4 _core neutros
CREATE OR REPLACE FUNCTION public._mural_criar_vaga_core(_colecao_id uuid, _subcolecao_id uuid, _semana text, _grupo text, _artigo_id uuid, _nome_provisorio text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public._mural_excluir_vaga_core(_vaga_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public._mural_vagas_plano_core(_colecao_id uuid, _artigo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN '[]'::jsonb;  -- mural_desativado: sem vagas do plano
END
$function$;

CREATE OR REPLACE FUNCTION public._mural_vaga_virar_card_core(_vaga_id uuid, _slot_plano_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public._mural_vaga_concluir_core(_vaga_id uuid, _modelo_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

-- (2) as 5 RPCs neutras
CREATE OR REPLACE FUNCTION public.mural_criar_vaga(_colecao_id uuid, _subcolecao_id uuid, _semana text, _grupo text, _artigo_id uuid, _nome_provisorio text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_excluir_vaga(_vaga_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_vagas_plano(_colecao_id uuid, _artigo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN '[]'::jsonb;  -- mural_desativado: sem vagas do plano
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_vaga_virar_card(_vaga_id uuid, _slot_plano_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_vaga_concluir(_vaga_id uuid, _modelo_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_data_lancamento(uuid,uuid,text)', 'fe1fe681acb4239b4c7ebf4f5f4b2e1f'),
      ('public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)', '2938f6f5eba7166554d8a99e58934551'),
      ('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)', '0c52cfee361b3433594d9dea5ac0b73b'),
      ('public._mural_excluir_vaga_core(uuid)', 'c6febcf845a100d4375dc6da0797b940'),
      ('public.mural_excluir_vaga(uuid)', '3ffc97e32b6975fe1c6ab896623d27a8'),
      ('public._mural_vagas_plano_core(uuid,uuid)', 'd95bcfd3f8374e32a73853be7752c993'),
      ('public.mural_vagas_plano(uuid,uuid)', 'd97b94695afa14f61375ac6efb15ca48'),
      ('public._mural_vaga_virar_card_core(uuid,uuid)', 'c0cfebd548b13868cfd1f755fe1f9194'),
      ('public.mural_vaga_virar_card(uuid,uuid)', '6e33540a51fa5adfd1e135b2e583bb34'),
      ('public._mural_vaga_concluir_core(uuid,uuid)', 'e1a12cb40c5e994a1d2265078e43dd39'),
      ('public.mural_vaga_concluir(uuid,uuid)', 'de2a88c4a7d8b37ded7d5725e02256f9')
    ) AS f(sig, neutro)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.neutro THEN
      RAISE EXCEPTION 'mural_down: pos-condicao falhou em % (texto neutro esperado)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- ACL preservada: os 5 wrappers seguem para authenticated/service_role; os 4 _core e o auxiliar so por dentro; a tabela e os dados ficam
  IF has_function_privilege('anon', 'public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)', 'EXECUTE') OR has_function_privilege('anon', 'public.mural_excluir_vaga(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mural_vagas_plano(uuid,uuid)', 'EXECUTE') OR has_function_privilege('anon', 'public.mural_vaga_virar_card(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mural_vaga_concluir(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_excluir_vaga_core(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._mural_vagas_plano_core(uuid,uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_vaga_virar_card_core(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._mural_vaga_concluir_core(uuid,uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_data_lancamento(uuid,uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'mural_down: pos-condicao falhou na ACL' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.mural_vagas') IS NULL THEN
    RAISE EXCEPTION 'mural_down: a tabela mural_vagas nao pode sumir neste inverso' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
