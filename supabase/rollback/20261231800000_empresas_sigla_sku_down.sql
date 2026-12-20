-- Volta da 20261231800000_empresas_sigla_sku (SEM trava de tabela: so catalogo).
-- Devolve `public.set_empresa_categorias` ao texto exato de ANTES (md5 f01e1a7e9fe9a56198fd66f486ec6af2).
-- A coluna `empresas.sigla_sku` e o gatilho `trg_empresas_sigla_sku` ficam inertes (nenhum dado e apagado; use o `_down_drop`
-- opcional em horario calmo para remove-los).
-- Ordem LIFO: SITE -> 20261231810000_sku_parte_fornecedor_down.sql -> ESTE. Recusa enquanto a 810000 estiver viva.
-- Idempotente. Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public._sku_fornecedor_modelo(uuid)') IS NOT NULL
     OR (to_regprocedure('public._sku_config_normaliza(jsonb)') IS NOT NULL
         AND pg_get_functiondef(to_regprocedure('public._sku_config_normaliza(jsonb)')) LIKE '%''fornecedor''%') THEN
    RAISE EXCEPTION 'emp_sku800_down: rode 20261231810000_sku_parte_fornecedor_down antes' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.set_empresa_categorias(jsonb,uuid[])')));
  IF v NOT IN ('d15c866107138da3a21f3ece7c285dc7', 'f01e1a7e9fe9a56198fd66f486ec6af2') THEN
    RAISE EXCEPTION 'emp_sku800_down: set_empresa_categorias com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.set_empresa_categorias(_empresa jsonb, _cats uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid := public.get_user_tenant_id();
  v_id     uuid := nullif(_empresa->>'id','')::uuid;
  v_tipo   text := _empresa->>'tipo';
  v_nome   text := trim(coalesce(_empresa->>'nome_fantasia',''));
  v_antes  jsonb;
begin
  if v_tenant is null then raise exception 'Sem tenant'; end if;
  if v_tipo not in ('material','servico') then raise exception 'Tipo de empresa inválido.'; end if;
  if v_nome = '' then raise exception 'Informe o nome fantasia.'; end if;
  if array_length(_cats,1) is null then raise exception 'Selecione ao menos uma categoria.'; end if;

  -- Categorias têm que ser do tenant (ou globais). Barra id de outra loja.
  if v_tipo = 'servico' then
    if exists (select 1 from unnest(_cats) c
               where not exists (select 1 from categorias_terceirizado t
                                 where t.id = c and (t.tenant_id = v_tenant or t.tenant_id is null))) then
      raise exception 'Categoria de serviço inválida para esta loja.';
    end if;
  else
    if exists (select 1 from unnest(_cats) c
               where not exists (select 1 from categorias_fornecedor f
                                 where f.id = c and (f.tenant_id = v_tenant or f.tenant_id is null))) then
      raise exception 'Categoria do fornecedor inválida para esta loja.';
    end if;
  end if;

  if v_id is null then
    insert into empresas (
      tipo, nome_fantasia, cnpj, razao_social, situacao_cadastral,
      telefone, email, logradouro, cep, municipio, uf, contato, observacoes, prazo_pagamento
    ) values (
      v_tipo, v_nome,
      nullif(_empresa->>'cnpj',''), nullif(_empresa->>'razao_social',''),
      nullif(_empresa->>'situacao_cadastral',''), nullif(_empresa->>'telefone',''),
      nullif(_empresa->>'email',''), nullif(_empresa->>'logradouro',''),
      nullif(_empresa->>'cep',''), nullif(_empresa->>'municipio',''),
      nullif(_empresa->>'uf',''), nullif(_empresa->>'contato',''),
      nullif(_empresa->>'observacoes',''), nullif(_empresa->>'prazo_pagamento','')
    ) returning id into v_id;  -- set_tenant_id_trg preenche tenant_id
  else
    update empresas set
      tipo = v_tipo,
      nome_fantasia = v_nome,
      cnpj = nullif(_empresa->>'cnpj',''),
      razao_social = nullif(_empresa->>'razao_social',''),
      situacao_cadastral = nullif(_empresa->>'situacao_cadastral',''),
      telefone = nullif(_empresa->>'telefone',''),
      email = nullif(_empresa->>'email',''),
      logradouro = nullif(_empresa->>'logradouro',''),
      cep = nullif(_empresa->>'cep',''),
      municipio = nullif(_empresa->>'municipio',''),
      uf = nullif(_empresa->>'uf',''),
      contato = nullif(_empresa->>'contato',''),
      observacoes = nullif(_empresa->>'observacoes',''),
      prazo_pagamento = nullif(_empresa->>'prazo_pagamento','')
    where id = v_id and tenant_id = v_tenant;
    if not found then raise exception 'Empresa não encontrada'; end if;
  end if;

  -- [auditoria global] as categorias da empresa sao apagadas e regravadas: a foto de ANTES (empresa nova = vazia) e, no fim, 1 registro com o que mudou
  v_antes := public._audit_secao_foto('empresa_cat', jsonb_build_object('id', v_id));

  -- Sincroniza junctions (limpa também a do OUTRO tipo, caso o tipo tenha mudado).
  delete from empresa_categorias_fornecedor where empresa_id = v_id and tenant_id = v_tenant;
  delete from empresa_categorias_servico     where empresa_id = v_id and tenant_id = v_tenant;
  if v_tipo = 'servico' then
    insert into empresa_categorias_servico (empresa_id, categoria_terceirizado_id)
    select v_id, unnest(_cats);
  else
    insert into empresa_categorias_fornecedor (empresa_id, categoria_fornecedor_id)
    select v_id, unnest(_cats);
  end if;

  perform public._audit_secao_registrar('empresa_cat', jsonb_build_object('id', v_id), v_antes);
  return v_id;
end $function$;

REVOKE EXECUTE ON FUNCTION public.set_empresa_categorias(jsonb, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_empresa_categorias(jsonb, uuid[]) TO authenticated, service_role;

DO $pos$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public.set_empresa_categorias(jsonb,uuid[])')));
  IF v <> 'f01e1a7e9fe9a56198fd66f486ec6af2' THEN
    RAISE EXCEPTION 'emp_sku800_down_pos: set_empresa_categorias md5 inesperado (%)', v USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
