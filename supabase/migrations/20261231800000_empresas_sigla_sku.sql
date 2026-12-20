-- Deploy C Item 1 (1/2): codigo do fornecedor no cadastro de Empresas (`public.empresas.sigla_sku`).
--   (1) Coluna nullable `public.empresas.sigla_sku text` (mesma convencao de `cores.sigla_sku` e `cores_apelido.sigla_sku`).
--   (2) Gatilho `trg_empresas_sigla_sku` (BEFORE INSERT OR UPDATE OF sigla_sku) reutilizando `public.fn_sigla_sku_normaliza()`
--       (`_sku_norm_sigla`: so A-Z e 0-9, sem acento nem espaco, MAIUSCULAS; vazio -> NULL).
--   (3) `public.set_empresa_categorias(jsonb, uuid[])`: grava `sigla_sku` no INSERT e no UPDATE (quando a chave vem no jsonb;
--       chamador antigo que omite a chave preserva o valor ja gravado). Auditoria `audit_empresas` cobre automaticamente.
-- ============================== TRAVA / HORARIO ==============================
-- ALTER TABLE empresas ADD COLUMN (sem DEFAULT) + CREATE TRIGGER pegam trava breve em `public.empresas` (lock_timeout 1500ms,
-- 3 tentativas; 55P03 = nada mudou, rode de novo). Nao toca auth/storage/realtime. Reaplicar com tudo no lugar e idempotente.
-- Ordem: aplicar ANTES da `20261231810000_sku_parte_fornecedor.sql` e ANTES do site.
-- Volta: `supabase/rollback/20261231800000_empresas_sigla_sku_down.sql` (so catalogo, devolve set_empresa_categorias; coluna e
-- gatilho ficam inertes) e opcional `20261231800000_empresas_sigla_sku_down_drop.sql` (horario calmo: apaga gatilho e coluna).
-- Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public._sku_norm_sigla(text)') IS NULL
     OR to_regprocedure('public.fn_sigla_sku_normaliza()') IS NULL THEN
    RAISE EXCEPTION 'emp_sku800_dep: _sku_norm_sigla ou fn_sigla_sku_normaliza ausentes' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.set_empresa_categorias(jsonb,uuid[])') IS NULL THEN
    RAISE EXCEPTION 'emp_sku800_dep: set_empresa_categorias ausente' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.set_empresa_categorias(jsonb,uuid[])')));
  IF v NOT IN ('f01e1a7e9fe9a56198fd66f486ec6af2', 'd15c866107138da3a21f3ece7c285dc7') THEN
    RAISE EXCEPTION 'emp_sku800_dep: set_empresa_categorias com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'empresas' AND column_name = 'sigla_sku'
                AND (data_type <> 'text' OR is_nullable <> 'YES')) THEN
    RAISE EXCEPTION 'emp_sku800_dep: empresas.sigla_sku ja existe com tipo inesperado' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DO $ddl$
DECLARE
  i int;
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'empresas' AND column_name = 'sigla_sku') THEN
        ALTER TABLE public.empresas ADD COLUMN sigla_sku text;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_trigger
                      WHERE tgrelid = 'public.empresas'::regclass AND tgname = 'trg_empresas_sigla_sku' AND NOT tgisinternal) THEN
        CREATE TRIGGER trg_empresas_sigla_sku
          BEFORE INSERT OR UPDATE OF sigla_sku ON public.empresas
          FOR EACH ROW EXECUTE FUNCTION public.fn_sigla_sku_normaliza();
      END IF;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'emp_sku800: nao consegui a trava de public.empresas em 3 tentativas - nada mudou' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$ddl$;

COMMENT ON COLUMN public.empresas.sigla_sku IS 'Codigo curto do fornecedor para o Formato do SKU (normalizado por fn_sigla_sku_normaliza: A-Z/0-9 maiusculas; vazio = NULL).';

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
      telefone, email, logradouro, cep, municipio, uf, contato, observacoes, prazo_pagamento, sigla_sku
    ) values (
      v_tipo, v_nome,
      nullif(_empresa->>'cnpj',''), nullif(_empresa->>'razao_social',''),
      nullif(_empresa->>'situacao_cadastral',''), nullif(_empresa->>'telefone',''),
      nullif(_empresa->>'email',''), nullif(_empresa->>'logradouro',''),
      nullif(_empresa->>'cep',''), nullif(_empresa->>'municipio',''),
      nullif(_empresa->>'uf',''), nullif(_empresa->>'contato',''),
      nullif(_empresa->>'observacoes',''), nullif(_empresa->>'prazo_pagamento',''),
      nullif(_empresa->>'sigla_sku','')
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
      prazo_pagamento = nullif(_empresa->>'prazo_pagamento',''),
      sigla_sku = case when _empresa ? 'sigla_sku' then nullif(_empresa->>'sigla_sku','') else sigla_sku end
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
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'empresas' AND column_name = 'sigla_sku'
                    AND data_type = 'text' AND is_nullable = 'YES') THEN
    RAISE EXCEPTION 'emp_sku800_pos: coluna empresas.sigla_sku ausente' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = 'public.empresas'::regclass AND tgname = 'trg_empresas_sigla_sku' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'emp_sku800_pos: gatilho trg_empresas_sigla_sku ausente' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.set_empresa_categorias(jsonb,uuid[])')));
  IF v <> 'd15c866107138da3a21f3ece7c285dc7' THEN
    RAISE EXCEPTION 'emp_sku800_pos: set_empresa_categorias md5 inesperado (%)', v USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.set_empresa_categorias(jsonb,uuid[])', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.set_empresa_categorias(jsonb,uuid[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'emp_sku800_pos: ACL incorreta em set_empresa_categorias' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
