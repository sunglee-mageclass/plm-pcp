-- Volta da 20261231620000_auditoria_gravadores: devolve os 2 textos de ANTES (fn_audit md5 63e5855f24d17914aef609e35ffc499b; _audit_evento_secao md5 b102e335029fcd1e14bdb6369ffef74a) por CREATE OR REPLACE. So catalogo, qualquer hora,
-- sem lock de tabela. A base da 610000 (colunas, audit_falhas, as 7 funcoes) FICA, inerte; as linhas ja gravadas com verbo/autor/ficha ficam como estao.
-- Os md5 DEPOIS, que a guarda aceita, sao 66172757c884d828a222d78f57ffc0bb e ac8e1388b110089943b8ba6720786601. Guarda: cada funcao no DEPOIS ou ja no ANTES (idempotente; texto desconhecido = P0001 `audg620d_texto`, NADA muda);
-- RECUSA (`audg620d_690_viva`) enquanto a chave _audit_exige_ator estiver LIGADA (rode antes o 20261231690000_auditoria_exige_ator_down).
-- Ordem LIFO: ... -> 690000_down -> ESTE -> 610000_down. Depois deste, os _down ANTIGOS que fixam o md5 63e5855f do fn_audit voltam a poder rodar (20261019300000, 20261103192000, 20261103199000, 20261231250000).
-- NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public.fn_audit()') IS NULL OR to_regprocedure('public._audit_evento_secao(uuid,uuid,text,text,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'audg620d_texto: fn_audit/_audit_evento_secao ausentes' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.fn_audit()')));
  IF v NOT IN ('63e5855f24d17914aef609e35ffc499b', '66172757c884d828a222d78f57ffc0bb') THEN
    RAISE EXCEPTION 'audg620d_texto: public.fn_audit com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._audit_evento_secao(uuid,uuid,text,text,jsonb)')));
  IF v NOT IN ('b102e335029fcd1e14bdb6369ffef74a', 'ac8e1388b110089943b8ba6720786601') THEN
    RAISE EXCEPTION 'audg620d_texto: public._audit_evento_secao com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._audit_exige_ator()') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public._audit_exige_ator()'))) = 'fafd37b7ffdfbeccd2c04fb39a207c9a' THEN
    RAISE EXCEPTION 'audg620d_690_viva: a chave _audit_exige_ator esta LIGADA - rode o 20261231690000_auditoria_exige_ator_down antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_audit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_row jsonb; v_old jsonb; v_new jsonb;
  v_tenant uuid; v_user uuid; v_nome text;
  v_acao text; v_verbo text; v_entidade text; v_rid uuid; v_rotulo text; v_desc text;
  v_dados jsonb;
BEGIN
  v_user := auth.uid();
  SELECT coalesce(nome, email) INTO v_nome FROM public.users WHERE id = v_user;

  IF (TG_OP = 'INSERT') THEN v_acao := 'criar'; v_verbo := 'Criou'; v_row := to_jsonb(NEW);
  ELSIF (TG_OP = 'UPDATE') THEN v_acao := 'editar'; v_verbo := 'Editou'; v_row := to_jsonb(NEW);
  ELSE v_acao := 'excluir'; v_verbo := 'Excluiu'; v_row := to_jsonb(OLD);
  END IF;

  -- tenant: a propria loja (tenants) ou a coluna tenant_id; null em tabelas globais.
  IF (TG_TABLE_NAME = 'tenants') THEN
    v_tenant := nullif(v_row->>'id','')::uuid;
  ELSIF (TG_TABLE_NAME = 'user_roles') THEN
    -- user_roles nao tem tenant_id: resolve pela loja do usuario.
    SELECT tenant_id INTO v_tenant FROM public.users WHERE id = nullif(v_row->>'user_id','')::uuid;
  ELSE
    v_tenant := nullif(v_row->>'tenant_id','')::uuid;
  END IF;
  v_rid := nullif(v_row->>'id','')::uuid;

  v_entidade := CASE TG_TABLE_NAME
    WHEN 'ocs_tecido' THEN 'OC de Tecido'
    WHEN 'ocs_aviamento' THEN 'OC de Aviamento'
    WHEN 'ordens_saida_tecido' THEN 'Ordem de Saída (Tecido)'
    WHEN 'ordens_saida_aviamento' THEN 'Ordem de Saída (Aviamento)'
    WHEN 'ordens_saida_aviamento_itens' THEN 'Item de Ordem de Saída (Aviamento)'
    WHEN 'modelos' THEN 'Modelo'
    WHEN 'cad' THEN 'CAD'
    WHEN 'controle_qualidade' THEN 'Controle de Qualidade'
    WHEN 'estoque_tecido_baixas' THEN 'Baixa de Estoque'
    WHEN 'parcelas' THEN 'Parcela (a pagar)'
    WHEN 'parcelas_servico' THEN 'Parcela de Serviço'
    WHEN 'lancamentos' THEN 'Lançamento'
    WHEN 'producao_terceirizados' THEN 'Produção de Serviços'
    WHEN 'producao_oficina' THEN 'Oficina'
    WHEN 'producao_acabamento' THEN 'Acabamento'
    WHEN 'direcionamento' THEN 'Direcionamento'
    WHEN 'artigos' THEN 'Tecido'
    WHEN 'aviamentos' THEN 'Aviamento'
    WHEN 'colaboradores' THEN 'Colaborador'
    WHEN 'empresas' THEN 'Empresa'
    WHEN 'representantes' THEN 'Representante'
    WHEN 'tenant_config' THEN 'Configuração da Loja'
    WHEN 'users' THEN 'Usuário'
    WHEN 'user_permissions' THEN 'Permissões de Usuário'
    WHEN 'user_roles' THEN 'Papel de Usuário'
    WHEN 'tenants' THEN 'Loja'
    WHEN 'system_settings' THEN 'Identidade do Sistema'
    ELSE TG_TABLE_NAME
  END;

  -- rotulo legivel do registro (numero/nome/codigo/ref/role), quando houver
  v_rotulo := coalesce(
    v_row->>'numero_pedido', v_row->>'numero_os', v_row->>'numero',
    v_row->>'rolo_codigo', v_row->>'nome', v_row->>'codigo_nome',
    v_row->>'ref', v_row->>'nome_sistema', v_row->>'role', ''
  );

  v_desc := v_verbo || ' ' || v_entidade || CASE WHEN v_rotulo <> '' THEN ' "' || v_rotulo || '"' ELSE '' END;

  -- UPDATE: so os campos que mudaram (ignora ruido); se nada relevante mudou, nao loga.
  IF (TG_OP = 'UPDATE') THEN
    v_old := to_jsonb(OLD); v_new := to_jsonb(NEW);
    SELECT jsonb_object_agg(e.key, jsonb_build_object('de', v_old->e.key, 'para', e.value))
      INTO v_dados
    FROM jsonb_each(v_new) AS e(key, value)
    WHERE (v_old->e.key) IS DISTINCT FROM e.value
      AND e.key NOT IN ('updated_at', 'created_at', 'rev', 'plan_rev');
    IF v_dados IS NULL THEN RETURN NULL; END IF;
  END IF;

  INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados)
  VALUES (v_tenant, v_user, v_nome, v_acao, v_entidade, TG_TABLE_NAME, v_rid, v_desc, v_dados);

  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- Auditoria NUNCA pode quebrar a operacao de negocio.
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public._audit_evento_secao(_modelo_id uuid, _tenant uuid, _entidade text, _tabela text, _diff jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_user uuid; v_nome text;
BEGIN
  IF _diff IS NULL OR _diff = '{}'::jsonb OR jsonb_typeof(_diff) <> 'object' THEN RETURN; END IF;
  v_user := auth.uid();
  SELECT coalesce(nome, email) INTO v_nome FROM public.users WHERE id = v_user;
  INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados)
  VALUES (_tenant, v_user, v_nome, 'editar', _entidade, _tabela, _modelo_id, 'Editou ' || _entidade, _diff);
EXCEPTION WHEN OTHERS THEN
  RETURN; -- auditoria nunca derruba o negocio (padrao fn_audit)
END $function$;

REVOKE EXECUTE ON FUNCTION public.fn_audit() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._audit_evento_secao(uuid, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.fn_audit()'))) <> '63e5855f24d17914aef609e35ffc499b'
     OR md5(pg_get_functiondef(to_regprocedure('public._audit_evento_secao(uuid,uuid,text,text,jsonb)'))) <> 'b102e335029fcd1e14bdb6369ffef74a' THEN
    RAISE EXCEPTION 'audg620d_pos: as 2 funcoes nao voltaram ao texto de antes' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
