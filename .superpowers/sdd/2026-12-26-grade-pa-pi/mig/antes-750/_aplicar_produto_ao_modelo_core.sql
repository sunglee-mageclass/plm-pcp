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
$function$
