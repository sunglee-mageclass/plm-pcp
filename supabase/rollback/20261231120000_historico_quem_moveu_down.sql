-- Inverso de supabase/migrations/20261231120000_historico_quem_moveu.sql (Historico do Planejamento: quem moveu o card).
-- GERADO por .superpowers/sdd/2026-12-14-exportar-lupa-copiar-historico/mig/gen_historico.py (nunca editar a mao).
-- O que faz: devolve o texto de ANTES de public.historico_modelo(uuid) (md5 0962a09b32b7ae16c4cc060c11863173): `quem` das etapas volta a NULL e o "Editou Modelo" gemeo volta a aparecer
-- inteiro (com status_desenvolvimento). Nenhum dado, tabela ou coluna: nada a perder; o shape do evento nunca mudou.
-- Guarda: so roda sobre o DEPOIS da ida (ou sobre o proprio ANTES, idempotente: 2a vez = no-op); recusa se outra frente mexeu no texto.
-- Trava: SO catalogo (CREATE OR REPLACE; nenhuma trava de tabela, nada em auth/storage/realtime). Qualquer hora.
-- ORDEM (LIFO): este e o PRIMEIRO _down da volta do lote do 61o (depois do SITE). ANTES de supabase/rollback/20261121100000_f5_historico_audit_down.sql, que faz
-- DROP FUNCTION IF EXISTS public.historico_modelo(uuid) SEM guarda de md5 (nao recusa com a ida viva: so a ordem protege).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public.historico_modelo(uuid)')));
  IF v IS NULL OR v NOT IN ('0962a09b32b7ae16c4cc060c11863173', 'dc0828e89f5c166a0802b6d36ca60523') THEN
    RAISE EXCEPTION 'hq_down: public.historico_modelo(uuid) com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.historico_modelo(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_ids uuid[];
  v_res jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado' USING ERRCODE = '42501';
  END IF;

  -- Posse: o modelo e da loja ativa do usuario (ou super admin). Sem oraculo: inexistente e de outra loja dao o MESMO erro.
  SELECT m.tenant_id INTO v_tenant
    FROM public.modelos m
   WHERE m.id = _modelo_id
     AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin());
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;

  -- Grafo do modelo (todos os ids em que o audit_log pode ter gravado registro_id para este produto).
  SELECT array_agg(DISTINCT x.id) INTO v_ids FROM (
    SELECT _modelo_id AS id
    UNION ALL SELECT c.id FROM public.cad c WHERE c.modelo_id = _modelo_id
    UNION ALL SELECT q.id FROM public.controle_qualidade q JOIN public.cad c ON c.id = q.cad_id WHERE c.modelo_id = _modelo_id
    UNION ALL SELECT t.id FROM public.producao_terceirizados t JOIN public.cad c ON c.id = t.cad_id WHERE c.modelo_id = _modelo_id
    UNION ALL SELECT o.id FROM public.producao_oficina o JOIN public.cad c ON c.id = o.cad_id WHERE c.modelo_id = _modelo_id
    UNION ALL SELECT d.id FROM public.direcionamento d JOIN public.cad c ON c.id = d.cad_id WHERE c.modelo_id = _modelo_id
    UNION ALL SELECT dl.id FROM public.direcionamento_lojas dl JOIN public.cad c ON c.id = dl.cad_id WHERE c.modelo_id = _modelo_id
    UNION ALL SELECT l.id FROM public.lancamentos l WHERE l.modelo_id = _modelo_id
    UNION ALL SELECT s.id FROM public.plan_tecido_slots s WHERE s.modelo_id = _modelo_id
    UNION ALL SELECT pa.id FROM public.produtos_acabados pa WHERE pa.modelo_id = _modelo_id
    UNION ALL SELECT pi.id FROM public.produtos_importados pi WHERE pi.modelo_id = _modelo_id
    UNION ALL SELECT oi.oc_tecido_id
                FROM public.modelo_tecido_oc_links k
                JOIN public.ocs_tecido_itens oi ON oi.id = k.oc_tecido_item_id
               WHERE k.modelo_id = _modelo_id
  ) x WHERE x.id IS NOT NULL;

  SELECT COALESCE(jsonb_agg(e.ev ORDER BY e.quando DESC, e.ord), '[]'::jsonb) INTO v_res FROM (
    SELECT a.created_at AS quando, 'a' || a.id::text AS ord,
           jsonb_build_object('tipo', 'audit', 'entidade', a.entidade, 'acao', a.acao, 'quem', a.user_nome,
                              'quando', a.created_at, 'dados', a.dados) AS ev
      FROM public.audit_log a
     WHERE a.registro_id = ANY (v_ids) AND a.tenant_id = v_tenant
    UNION ALL
    SELECT h.entrou_at, 'k' || h.id::text,
           jsonb_build_object('tipo', 'etapa', 'entidade', 'Etapa', 'acao', 'mover', 'quem', NULL::text,
                              'quando', h.entrou_at, 'dados', jsonb_build_object('status', h.status, 'origem', h.origem))
      FROM public.modelo_kanban_historico h
     WHERE h.modelo_id = _modelo_id AND h.tenant_id = v_tenant
  ) e;

  RETURN v_res;
END $function$;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.historico_modelo(uuid)'))) IS DISTINCT FROM '0962a09b32b7ae16c4cc060c11863173' THEN
    RAISE EXCEPTION 'hq_down: pos-condicao falhou em public.historico_modelo(uuid) (esperado 0962a09b32b7ae16c4cc060c11863173)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.historico_modelo(uuid)') AND coalesce(p.proacl::text, '') = '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
                    AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype = 'jsonb'::regtype) THEN
    RAISE EXCEPTION 'hq_down: ACL/atributos de public.historico_modelo(uuid) mudaram' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
