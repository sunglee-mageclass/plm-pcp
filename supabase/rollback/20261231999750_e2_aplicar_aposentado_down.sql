-- Inverso (FREIO) de supabase/migrations/20261231999750_e2_aplicar_aposentado.sql - GERADO por gerar-e2.mjs (alvo 750; os textos de ANTES, lidos da copia - nunca editar a mao).
--   1. guarda: md5 das 1 funcoes redefinidas em (depois, antes). LIFO: rode ANTES dos inversos de tarefas posteriores da frente que redefinam estes nucleos e DEPOIS das que os chamam.
--   2. devolve o texto de ANTES (CREATE OR REPLACE; ACL mantida). Esta migration nao criou nada: nao ha _down_drop; a funcao aposentada so sai de vez na faxina.
-- Sem trava de tabela. Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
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
      ('public._aplicar_produto_ao_modelo_core(uuid)', '24c3488391ac79b8d9646517eaf97b44', 'e390be31844a06aa20e3ea92f2710567')) AS t(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS NULL OR v NOT IN (f.depois, f.antes) THEN
      RAISE EXCEPTION 'e2g9975_down: % mudou depois da ida (md5 %) - desfaca antes o que veio por cima', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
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
declare
  v_tenant uuid;
  p record;
  v_grade jsonb;
  v_total numeric;
  rec record;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;
  v_tenant := public.get_user_tenant_id();
  if v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inativa ou sem tenant — operação não permitida' using errcode = '42501';
  end if;

  select * into p from public.produtos_acabados where id = _produto_id and tenant_id = v_tenant;
  if not found then
    raise exception 'Produto não encontrado';
  end if;
  if p.modelo_id is null then
    raise exception 'Este produto ainda não tem card no Planejamento — crie o card antes de aplicar.'
      using errcode = 'P0001';
  end if;

  -- Re-empurra APENAS modelo_grades (o modelo é o dono de nome/taxonomia depois de criado).
  delete from public.modelo_grades where modelo_id = p.modelo_id;
  for rec in select ordem, qtd from public.produto_acabado_variantes where produto_acabado_id = _produto_id loop
    v_grade := public._pa_grade_variante(p.grupo_id, p.grade_proporcao, rec.qtd);
    select coalesce(sum((value)::numeric), 0) into v_total from jsonb_each_text(v_grade);
    insert into public.modelo_grades (modelo_id, variante_numero, grades, grade_total)
    values (p.modelo_id, rec.ordem, v_grade, v_total::int);
  end loop;
end;
$function$;

DO $pos$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._aplicar_produto_ao_modelo_core(uuid)', '24c3488391ac79b8d9646517eaf97b44')) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9975_down: % nao voltou ao texto de antes', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF coalesce((SELECT string_agg(x.sig || '=' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(x.sig)), ''), E'\n' ORDER BY x.sig)
         FROM (VALUES
      ('public._aplicar_produto_ao_modelo_core(uuid)')) AS x(sig)), '') IS DISTINCT FROM coalesce(current_setting('e2g9975.acl', true), '') THEN
    RAISE EXCEPTION 'e2g9975_down: a ACL das funcoes redefinidas mudou' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
