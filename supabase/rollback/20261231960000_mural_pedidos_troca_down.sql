-- Inverso (NEUTRO) de supabase/migrations/20261231960000_mural_pedidos_troca.sql (Mural: os pedidos de troca de lancamento).
-- O que faz: as 3 RPCs (mural_pedir_troca, mural_cancelar_troca, mural_decidir_troca) e os 3 _core viram NEUTROS (assinatura, DEFINER, search_path e ACL preservados) e RECUSAM (P0001 'mural_desativado');
--   as 2 funcoes de gatilho (fn_mural_pedido_unico e fn_mural_pedido_velho) viram PASSA-DIRETO: os gatilhos trg_mural_pedido_unico e trg_mural_pedido_velho continuam la, mas nao fazem mais nada. A TABELA
--   public.mural_pedidos_troca, os pedidos, os 2 gatilhos, a publicacao do Realtime e a policy FICAM: quem ja pediu nao perde nada e reaplicar a ida volta a funcionar. O DROP e o 20261231960000_mural_pedidos_troca_down_drop.sql.
--   Efeito no card: com o inverso aplicado, um pedido pendente deixa de ser cancelado quando o card muda por outro caminho; se a ida voltar, a aprovacao ainda confere o "de" do card (mural_troca_card_mudou).
-- Guarda: so roda sobre o DEPOIS da ida (ou sobre o proprio NEUTRO, idempotente); recusa se outra frente mexeu no texto de uma das funcoes. Ida ausente = recusa.
-- Trava: SO catalogo (CREATE OR REPLACE; nenhuma trava de tabela, nada em auth/storage/realtime). Qualquer hora.
-- Ordem (LIFO): SITE primeiro (o Mural chama as RPCs), depois ESTE arquivo, depois o inverso da 950000 (se viva) e por ultimo o da 940000.
-- Site novo + banco neutro: pedir/cancelar/decidir dao erro (a tela avisa); os pedidos ja feitos continuam lidos (a tabela fica).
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
      ('public.fn_mural_pedido_unico()', '25caf04d93ea13ff71b749f460e1826f', 'de051cc41ced379f78cdd60311ae4b95'),
      ('public.fn_mural_pedido_velho()', 'b3cdbc706f80779509424c1b308bfeeb', '71884ed61b7d055992b715b798c827d7'),
      ('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', '9fe8c0d85e467eb54640bd37e0c56691', '53dec68e22311abdcaa74b2fd65331eb'),
      ('public.mural_pedir_troca(uuid,uuid,uuid,text,text)', '4d95079eec4eebb31535c37ef0fb93fb', '39b2c6662c0505c3dfcd02f11445e6bd'),
      ('public._mural_cancelar_troca_core(uuid)', '73b0d2e097ec4db6a1ad5d94b0dac06b', 'b094c856f2506ef065a67ad82437d52f'),
      ('public.mural_cancelar_troca(uuid)', '80013ed28517bd5f400d91015fb511b1', '4add7b43dea4a695adf0951b3bce3a0d'),
      ('public._mural_decidir_troca_core(uuid,boolean,text)', 'aadd0bd05b1854cab0adbf1bf9fad42a', '6c65ece66685e870020c79acb5e95aa1'),
      ('public.mural_decidir_troca(uuid,boolean,text)', 'b5e5bb4f387fd40ea547ccad030fa18e', '55b09b8bd226e1278881a20ccffde59b')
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

-- (1) as 2 funcoes de gatilho: passa-direto
CREATE OR REPLACE FUNCTION public.fn_mural_pedido_unico()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION public.fn_mural_pedido_velho()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN NULL;
END
$function$;

-- (2) os 3 _core neutros
CREATE OR REPLACE FUNCTION public._mural_pedir_troca_core(_modelo_id uuid, _para_colecao_id uuid, _para_subcolecao_id uuid, _para_semana text, _motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public._mural_cancelar_troca_core(_pedido_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public._mural_decidir_troca_core(_pedido_id uuid, _aprovar boolean, _motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

-- (3) os 3 wrappers neutros
CREATE OR REPLACE FUNCTION public.mural_pedir_troca(_modelo_id uuid, _para_colecao_id uuid, _para_subcolecao_id uuid, _para_semana text, _motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_cancelar_troca(_pedido_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_decidir_troca(_pedido_id uuid, _aprovar boolean, _motivo text)
 RETURNS jsonb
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
      ('public.fn_mural_pedido_unico()', 'de051cc41ced379f78cdd60311ae4b95'),
      ('public.fn_mural_pedido_velho()', '71884ed61b7d055992b715b798c827d7'),
      ('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', '53dec68e22311abdcaa74b2fd65331eb'),
      ('public.mural_pedir_troca(uuid,uuid,uuid,text,text)', '39b2c6662c0505c3dfcd02f11445e6bd'),
      ('public._mural_cancelar_troca_core(uuid)', 'b094c856f2506ef065a67ad82437d52f'),
      ('public.mural_cancelar_troca(uuid)', '4add7b43dea4a695adf0951b3bce3a0d'),
      ('public._mural_decidir_troca_core(uuid,boolean,text)', '6c65ece66685e870020c79acb5e95aa1'),
      ('public.mural_decidir_troca(uuid,boolean,text)', '55b09b8bd226e1278881a20ccffde59b')
    ) AS f(sig, neutro)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.neutro THEN
      RAISE EXCEPTION 'mural_down: pos-condicao falhou em % (texto neutro esperado)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- ACL preservada: os 3 wrappers seguem para authenticated/service_role; os 3 _core e as 2 funcoes de gatilho so por dentro; a tabela, os dados e os 2 gatilhos ficam
  IF has_function_privilege('anon', 'public.mural_pedir_troca(uuid,uuid,uuid,text,text)', 'EXECUTE') OR has_function_privilege('anon', 'public.mural_cancelar_troca(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mural_decidir_troca(uuid,boolean,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_pedir_troca(uuid,uuid,uuid,text,text)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.mural_cancelar_troca(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_decidir_troca(uuid,boolean,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_cancelar_troca_core(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._mural_decidir_troca_core(uuid,boolean,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_mural_pedido_unico()', 'EXECUTE') OR has_function_privilege('authenticated', 'public.fn_mural_pedido_velho()', 'EXECUTE') THEN
    RAISE EXCEPTION 'mural_down: pos-condicao falhou na ACL' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.mural_pedidos_troca') IS NULL THEN
    RAISE EXCEPTION 'mural_down: a tabela mural_pedidos_troca nao pode sumir neste inverso' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
