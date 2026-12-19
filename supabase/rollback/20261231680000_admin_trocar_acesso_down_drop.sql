-- APAGA de verdade a funcao public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean) (20261231680000). OPCIONAL, DEPOIS do SITE antigo no ar (o site novo chama a funcao: apagada com ele no ar, a troca de
-- acesso de usuario falha com "atualizacao do banco pendente"), em horario calmo. Nenhum dado se perde (a funcao nao guarda nada), por isso nao pede confirmacao.
-- Guarda: RECUSA (P0001 `audg680x_em_uso`, NADA muda) se outra funcao de public a cita; `audg680x_texto` se o texto nao e o aceito. Sem a funcao = no-op (idempotente).
-- NUNCA \i dentro de uma transacao de teste (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  IF to_regprocedure('public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)') IS NULL THEN
    RAISE NOTICE 'audg680x: admin_trocar_acesso ja nao existe - nada a fazer';
    RETURN;
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)')));
  IF v <> 'f05ebd95f2c2193ec4a0bc073cab20a0' THEN
    RAISE EXCEPTION 'audg680x_texto: public.admin_trocar_acesso com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
  SELECT p.proname INTO r FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> to_regprocedure('public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)')::oid AND p.prosrc ILIKE '%admin_trocar_acesso%' LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'audg680x_em_uso: a funcao % cita admin_trocar_acesso - volte-a antes; nada foi mudado', r.proname USING ERRCODE = 'P0001';
  END IF;
  DROP FUNCTION public.admin_trocar_acesso(uuid, text, uuid, text, text, boolean);
END
$guarda$;

NOTIFY pgrst, 'reload schema';
COMMIT;
