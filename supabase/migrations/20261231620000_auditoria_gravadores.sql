-- Auditoria global (Deploy B, Task 2, parte 2 de 3): os 2 GRAVADORES passam a usar a base da 610000. Troca EXATA de texto (so estas 2 funcoes; nenhum gatilho e tocado, nenhuma tabela):
--   fn_audit()  (gatilho AFTER em 33 tabelas, DEFINER) - o que muda:
--     * app.audit_silencio = '<tabela>[,<tabela>]' cala SO a tabela nomeada (D7; a funcao de secao liga e restaura);
--     * o AUTOR vem de _audit_autor() (login; depois o cabecalho da chave de servico; depois "Sistema (motivo)") - antes era so auth.uid() (D1);
--     * grava as 6 colunas novas: verbo (_audit_verbo, a regra unica), modelo_id (o proprio card; ou modelo_id da linha; ou via cad_id), rotulo (REF ou nome do card; nas outras tabelas o rotulo de sempre),
--       origem, motivo, salvar_id;
--     * o registro de EXCLUSAO guarda a FICHA {campo:{de:valor,para:null}} em dados (D8; antes dados era nulo);
--     * o bloco EXCEPTION (D5): acao CRITICA (_audit_critica: baixa de estoque, usuarios/papeis/permissoes, pagar/desfazer parcela, fechar/reabrir custo/preco/lacrado) que nao consegue registrar RECUSA a
--       gravacao inteira (P0001 auditoria_obrigatoria: <tabela>); com a chave _audit_exige_ator LIGADA, tambem a critica pela chave de servico sem cabecalho (auditoria_sem_autor); as demais seguem e a
--       falha vai para audit_falhas. Um erro ao gravar a falha nunca derruba o negocio.
--     * As linhas de INSERT/UPDATE guardam acao, entidade, tabela, registro_id, descricao, dados e tenant_id IGUAIS as de antes (historico_modelo e os 3 extratos de estoque nao mudam: RF-6).
--       Muda so o autor onde antes era nulo ("Sistema (motivo)") e as 6 colunas novas.
--   _audit_evento_secao(uuid,uuid,text,text,jsonb)  (registro de SECAO, DEFINER; mesma assinatura): autor por _audit_autor, verbo `salvou`, modelo_id/rotulo do card (se existir), origem/motivo/salvar_id;
--     a falha vai para audit_falhas (operacao 'SECAO') e a funcao devolve - nunca derruba o salvamento (as 14 funcoes que a chamam ja a tratam assim).
-- ACCEPTED-MD5 (md5 do pg_get_functiondef):
--   public.fn_audit()  ANTES 63e5855f24d17914aef609e35ffc499b  DEPOIS 66172757c884d828a222d78f57ffc0bb
--   public._audit_evento_secao(uuid,uuid,text,text,jsonb)  ANTES b102e335029fcd1e14bdb6369ffef74a  DEPOIS ac8e1388b110089943b8ba6720786601
-- Guarda: a 610000 esta viva (as 7 funcoes no texto dela - a chave pode ja estar no texto da 690000 - e a tabela audit_falhas e as 6 colunas existem; senao `audg620_610`); cada funcao esta no ANTES ou no DEPOIS desta
-- migration (idempotente; texto desconhecido = P0001 `audg620_texto`, NADA muda); o gatilho fn_audit existe em ao menos 30 tabelas (`audg620_gatilhos`).
-- ORDEM: depois da 610000; o site novo vai DEPOIS do banco. VOLTA (LIFO): 690000_down -> 620000_down (devolve os 2 textos de antes) -> 610000_down. Vale a ordem: com esta migration viva, os _down
-- ANTIGOS que fixam o md5 63e5855f do fn_audit (20261019300000, 20261103192000, 20261103199000, 20261231250000) recusam - rode o _down desta ANTES deles.
-- Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza). Nao toma lock de tabela (CREATE OR REPLACE de 2 funcoes).
-- Volta: supabase/rollback/20261231620000_auditoria_gravadores_down.sql.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
  n bigint;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._audit_vira(jsonb,text)', ARRAY['238c83e980f22e06ec1ba6364d90c6b0']::text[]),
      ('public._audit_verbo(text,text,jsonb)', ARRAY['08c3b4e28a7540713f136e37d18efca5']::text[]),
      ('public._audit_critica(text,text)', ARRAY['e527685b2e8be8268041def098ab883f']::text[]),
      ('public._audit_ficha(jsonb)', ARRAY['5e0721db9b1d8ba89e6fdecdd96a4107']::text[]),
      ('public._audit_exige_ator()', ARRAY['595d6063a789208ad8bfb6e41a42d5ae', 'fafd37b7ffdfbeccd2c04fb39a207c9a']::text[]),
      ('public._audit_autor()', ARRAY['9818d76a40e0b4fbc2225d322b5ab44b']::text[]),
      ('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)', ARRAY['12d5045ba94bb2bd6b9449a0d68813fa']::text[])
    ) AS x(sig, aceitos) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'audg620_610: % ausente - aplique a 20261231610000 antes; nada foi mudado', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF NOT (v = ANY (r.aceitos)) THEN
      RAISE EXCEPTION 'audg620_610: % com md5 % (a 610000 espera outro texto) - nada foi mudado', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regclass('public.audit_falhas') IS NULL OR (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'audit_log'
       AND column_name IN ('verbo', 'modelo_id', 'rotulo', 'origem', 'motivo', 'salvar_id')) <> 6 THEN
    RAISE EXCEPTION 'audg620_610: audit_falhas ou as 6 colunas de audit_log ausentes - aplique a 20261231610000 antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.fn_audit()')));
  IF v NOT IN ('63e5855f24d17914aef609e35ffc499b', '66172757c884d828a222d78f57ffc0bb') THEN
    RAISE EXCEPTION 'audg620_texto: public.fn_audit com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._audit_evento_secao(uuid,uuid,text,text,jsonb)')));
  IF v NOT IN ('b102e335029fcd1e14bdb6369ffef74a', 'ac8e1388b110089943b8ba6720786601') THEN
    RAISE EXCEPTION 'audg620_texto: public._audit_evento_secao com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO n FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgfoid = 'public.fn_audit()'::regprocedure;
  IF n < 30 THEN
    RAISE EXCEPTION 'audg620_gatilhos: esperado o gatilho do fn_audit em ao menos 30 tabelas, achei % - nada foi mudado', n USING ERRCODE = 'P0001';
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
  v_vb text; v_crit boolean := false; v_aut record; v_modelo uuid; v_rot text; v_msg text; v_sqlstate text;
BEGIN
  -- D7: dentro de uma funcao de secao que ja grava o proprio registro, app.audit_silencio = '<tabela>[,<tabela>]' cala SO a tabela nomeada.
  IF TG_TABLE_NAME = ANY (string_to_array(replace(coalesce(current_setting('app.audit_silencio', true), ''), ' ', ''), ',')) THEN
    RETURN NULL;
  END IF;
  -- D5: a TABELA ja diz se a acao e critica; o verbo (abaixo) so refina. Se o erro vier antes de o verbo existir, vale esta.
  v_crit := public._audit_critica(TG_TABLE_NAME, NULL);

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
  ELSIF (TG_OP = 'DELETE') THEN
    -- D8: o registro excluido guarda a FICHA {campo:{de:valor,para:null}} (o formato que a tela antiga ja le).
    v_dados := public._audit_ficha(v_row);
  END IF;

  -- D1: quem fez (login; depois o cabecalho da chave de servico; depois "Sistema (motivo)").
  SELECT * INTO v_aut FROM public._audit_autor();
  v_user := v_aut.user_id;
  v_nome := v_aut.nome;
  v_vb := public._audit_verbo(TG_TABLE_NAME, v_acao, v_dados);
  v_crit := public._audit_critica(TG_TABLE_NAME, v_vb);
  IF v_crit AND public._audit_exige_ator() AND v_aut.origem = 'sistema' AND v_aut.motivo IN ('servidor', 'servidor: autor desconhecido') THEN
    RAISE EXCEPTION 'auditoria_sem_autor: %', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;

  -- a que produto a linha pertence (a lupa da tela procura por aqui) e o rotulo (REF ou nome do card; nas outras tabelas o rotulo de sempre)
  IF TG_TABLE_NAME = 'modelos' THEN
    v_modelo := v_rid;
    v_rot := coalesce(nullif(v_row->>'ref', ''), nullif(v_row->>'nome', ''));
  ELSE
    v_rot := nullif(v_rotulo, '');
    IF v_row ? 'modelo_id' THEN
      v_modelo := nullif(v_row->>'modelo_id', '')::uuid;
    ELSIF v_row ? 'cad_id' THEN
      SELECT c.modelo_id INTO v_modelo FROM public.cad c WHERE c.id = nullif(v_row->>'cad_id', '')::uuid;
    END IF;
  END IF;

  INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, verbo, modelo_id, rotulo, origem, motivo, salvar_id)
  VALUES (v_tenant, v_user, v_nome, v_acao, v_entidade, TG_TABLE_NAME, v_rid, v_desc, v_dados, v_vb, v_modelo, v_rot, v_aut.origem, v_aut.motivo, v_aut.salvar_id);

  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  -- D5: acao CRITICA (ver _audit_critica) nunca fica sem registro: a gravacao do negocio inteira volta. Sem autor (chave ligada) tambem.
  IF v_msg LIKE 'auditoria_sem_autor:%' THEN
    RAISE;
  END IF;
  IF v_crit THEN
    RAISE EXCEPTION 'auditoria_obrigatoria: %', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  -- as outras: a gravacao do negocio segue e a falha fica em audit_falhas (um erro AQUI tambem nunca derruba o negocio).
  BEGIN
    INSERT INTO public.audit_falhas (tabela, operacao, sqlstate, mensagem, user_id, tenant_id)
    VALUES (TG_TABLE_NAME, TG_OP, v_sqlstate, left(v_msg, 500), v_user, v_tenant);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public._audit_evento_secao(_modelo_id uuid, _tenant uuid, _entidade text, _tabela text, _diff jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_aut record;
  v_uid uuid;
  v_modelo uuid;
  v_rot text;
  v_msg text;
  v_sqlstate text;
BEGIN
  IF _diff IS NULL OR _diff = '{}'::jsonb OR jsonb_typeof(_diff) <> 'object' THEN RETURN; END IF;
  SELECT * INTO v_aut FROM public._audit_autor();
  v_uid := v_aut.user_id;
  SELECT m.id, coalesce(nullif(m.ref, ''), m.nome) INTO v_modelo, v_rot FROM public.modelos m WHERE m.id = _modelo_id;
  INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, verbo, modelo_id, rotulo, origem, motivo, salvar_id)
  VALUES (_tenant, v_uid, v_aut.nome, 'editar', _entidade, _tabela, _modelo_id, 'Editou ' || _entidade, _diff, public._audit_verbo(_tabela, 'salvar', _diff), v_modelo, v_rot, v_aut.origem, v_aut.motivo, v_aut.salvar_id);
EXCEPTION WHEN OTHERS THEN
  -- registro de secao NUNCA derruba o negocio (padrao fn_audit): a falha vai para audit_falhas e a funcao devolve
  GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  BEGIN
    INSERT INTO public.audit_falhas (tabela, operacao, sqlstate, mensagem, user_id, tenant_id)
    VALUES (_tabela, 'SECAO', v_sqlstate, left(v_msg, 500), v_uid, _tenant);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN;
END $function$;

-- grants: CREATE OR REPLACE preserva a ACL (postgres + service_role); so reafirma que PUBLIC/anon/authenticated nao executam
REVOKE EXECUTE ON FUNCTION public.fn_audit() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._audit_evento_secao(uuid, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_audit()', '66172757c884d828a222d78f57ffc0bb', 'fn_audit'),
      ('public._audit_evento_secao(uuid,uuid,text,text,jsonb)', 'ac8e1388b110089943b8ba6720786601', '_audit_evento_secao')
    ) AS x(sig, depois, nome) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v <> r.depois THEN
      RAISE EXCEPTION 'audg620_pos: % ficou com md5 % (esperado %)', r.sig, v, r.depois USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = r.nome) <> 1 THEN
      RAISE EXCEPTION 'audg620_pos: % tem mais de 1 assinatura', r.nome USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0)
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'audg620_pos: % com EXECUTE errado (so service_role)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
