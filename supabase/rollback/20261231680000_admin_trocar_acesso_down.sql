-- Volta da 20261231680000_admin_trocar_acesso: NAO HA O QUE DESFAZER - e so GUARDA. A migration so ACRESCENTA uma funcao (public.admin_trocar_acesso) que SO o site novo chama; com o site ANTIGO
-- no ar ela fica INERTE (ninguem a chama, nenhuma tabela, coluna ou dado mudou). Este arquivo existe para a volta ficar completa e na ordem: ele RECUSA (P0001 `audg680d_em_uso`, NADA muda)
-- se OUTRA funcao de public a cita (quem depende dela volta antes), e `audg680d_texto` se o texto da funcao nao e o aceito. Sem a funcao = no-op.
-- Ordem: SITE antigo no ar -> ESTE (opcional, so confere) -> _down_drop (apaga a funcao; opcional, depois, horario calmo). NUNCA \i dentro de uma transacao de teste (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  IF to_regprocedure('public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)') IS NULL THEN
    RAISE NOTICE 'audg680d: admin_trocar_acesso nao existe - nada a fazer';
    RETURN;
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)')));
  IF v <> 'f05ebd95f2c2193ec4a0bc073cab20a0' THEN
    RAISE EXCEPTION 'audg680d_texto: public.admin_trocar_acesso com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
  SELECT p.proname INTO r FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> to_regprocedure('public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)')::oid AND p.prosrc ILIKE '%admin_trocar_acesso%' LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'audg680d_em_uso: a funcao % cita admin_trocar_acesso - volte-a antes; nada foi mudado', r.proname USING ERRCODE = 'P0001';
  END IF;
  RAISE NOTICE 'audg680d: nada a desfazer (a funcao fica inerte para o site antigo); para apagar use o _down_drop';
END
$guarda$;

NOTIFY pgrst, 'reload schema';
COMMIT;
