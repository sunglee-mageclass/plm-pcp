-- Volta da 20261231640000_auditoria_acoes: devolve os 13 textos de ANTES (set_user_permissions, salvar_papel, excluir_papel, aprovar_servico_mo, reprocessar_faltas_corte, integracao_gerar_json_confirmar, salvar_plan_tecido_cards,
-- excluir_loja, _salvar_oc_tecido_core, _salvar_oc_aviamento_core, salvar_oc_etiqueta, reset_loja, regerar_skus_loja_aplicar) por CREATE OR REPLACE e APAGA as 5 auxiliares (_audit_perms_snap, _audit_perms_dif - so
-- set_user_permissions, salvar_papel e excluir_papel as chamavam; _audit_oc_itens_foto, _audit_oc_itens_registrar - os 3 savers de OC; _audit_oc_itens_excluida - o gatilho da exclusao da OC, 630000). So catalogo, qualquer hora, sem lock de tabela. Os registros ja gravados ficam.
-- md5 de ANTES: set_user_permissions 9a0cc89cec2f843ab2a5bf408cafecdf; salvar_papel ede0d4ad42c0f8f772207aae18e4b670; aprovar_servico_mo 48667b282196830bcb132db561782b84; reprocessar_faltas_corte 37f6c5bd58a024be901140fc70907e3e; integracao_gerar_json_confirmar e53973ef946a10dded322143f036508d; salvar_plan_tecido_cards 0c73eaa77e731f0d92eec26795dace48; excluir_loja 59233923358161cf99c1733e3d118570; excluir_papel 3b6376d53c933686047397b68885b4d8; _salvar_oc_tecido_core f16794002460b3229e41bbb47c9e765a; _salvar_oc_aviamento_core b00e6c195035f4588f492e306c4ca536; salvar_oc_etiqueta ad6c775a57fedcc38fb6711af63237c8; reset_loja 32cebd6e81bf0ce0d2bd2235c3ac7e3b; regerar_skus_loja_aplicar 90bed8b60f62326056025ec451a33ceb
-- Guarda: cada funcao no DEPOIS ou ja no ANTES (idempotente; texto desconhecido = P0001 `audg640d_texto`, NADA muda); outra funcao de public citando uma das 4 auxiliares = P0001 `audg640d_em_uso`.
-- ATENCAO: o Salvar da OC de tecido volta ao texto SEM o silencio; os gatilhos proprios da 630000 seguem vivos ate o _down_drop dela e o dos itens passa a gravar 1 linha por item mexido no Salvar.
-- Com a volta, os _down ANTIGOS que fixam o md5 de uma destas 13 funcoes voltam a poder rodar. Ordem LIFO: ... -> ESTE -> 630000_down -> 620000_down. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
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
      ('public.set_user_permissions(uuid,uuid,jsonb)', '9a0cc89cec2f843ab2a5bf408cafecdf', '70169b8a893e7bf19ab0c4a6f19d6127'),
      ('public.salvar_papel(uuid,uuid,text,text,jsonb)', 'ede0d4ad42c0f8f772207aae18e4b670', '4bb5049a62c38f58b1ab47b325270049'),
      ('public.aprovar_servico_mo(uuid,uuid,boolean,text)', '48667b282196830bcb132db561782b84', 'a24f7bc06f94b9f5fbfa63ff9e33a822'),
      ('public.reprocessar_faltas_corte(uuid)', '37f6c5bd58a024be901140fc70907e3e', '47a852b5ba5e19c9d654af85602aed3e'),
      ('public.integracao_gerar_json_confirmar(uuid,jsonb)', 'e53973ef946a10dded322143f036508d', 'f2c7b948efd447c7a9ce8849327f5266'),
      ('public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)', '0c73eaa77e731f0d92eec26795dace48', '9e71aba7c5cb8a06adc6614799c43144'),
      ('public.excluir_loja(uuid)', '59233923358161cf99c1733e3d118570', 'b67e0568e8d5de6572ff0c38ec20796f'),
      ('public.excluir_papel(uuid,uuid)', '3b6376d53c933686047397b68885b4d8', '5b32820aeb6b3dc3a5373dd732414c39'),
      ('public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)', 'f16794002460b3229e41bbb47c9e765a', '9c0db62ca8417051100e8de3efeb3a93'),
      ('public._salvar_oc_aviamento_core(uuid,jsonb,jsonb,integer)', 'b00e6c195035f4588f492e306c4ca536', '464fc1048adf62c7f5724f4e13892dce'),
      ('public.salvar_oc_etiqueta(uuid,jsonb,jsonb,integer)', 'ad6c775a57fedcc38fb6711af63237c8', 'aaa03e0ff0f1f3128ed4ba59115afaf6'),
      ('public.reset_loja(uuid)', '32cebd6e81bf0ce0d2bd2235c3ac7e3b', '9273eca4b4db53175006da8e6d16e714'),
      ('public.regerar_skus_loja_aplicar(uuid,jsonb)', '90bed8b60f62326056025ec451a33ceb', 'f911af1bf50c83d5104be804abfc6ee0')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'audg640d_texto: % ausente', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'audg640d_texto: % com texto desconhecido (md5 %) - nada foi mudado', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT count(*) INTO n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname NOT IN ('_audit_perms_snap', '_audit_perms_dif', '_audit_oc_itens_foto', '_audit_oc_itens_registrar', '_audit_oc_itens_excluida', 'set_user_permissions', 'salvar_papel', 'excluir_papel',
                           '_salvar_oc_tecido_core', '_salvar_oc_aviamento_core', 'salvar_oc_etiqueta', 'fn_audit_oc_excluida')
     AND p.prosrc ~ '_audit_(perms_(snap|dif)|oc_itens_(foto|registrar|excluida))\y';
  IF n > 0 THEN
    RAISE EXCEPTION 'audg640d_em_uso: % funcao(oes) de public citam as auxiliares - desfaca-as antes; nada foi mudado', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.set_user_permissions(_user_id uuid, _tenant_id uuid, _perms jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_papel uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;

  -- Authz: super_admin escolhe a loja (_tenant_id); tenant_admin só a própria.
  IF public.is_super_admin() THEN
    v_tenant := _tenant_id;
  ELSIF public.is_tenant_admin() THEN
    v_tenant := public.get_user_tenant_id();
  ELSE
    RAISE EXCEPTION 'Sem permissão para gerenciar permissões';
  END IF;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Loja não informada'; END IF;

  -- Alvo tem que ser da loja resolvida.
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = _user_id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Usuário não pertence à loja';
  END IF;

  SELECT papel_id INTO v_papel FROM public.users WHERE id = _user_id;

  -- [preco delegacao] "nao da o que nao tem": tenant_admin so concede/retira preco (ver/editar) se ELE proprio tem EDITAR daquela chave de preco
  -- (_pode_editar_preco habilita conceder Leitor e Editor; super admin sempre). Compara o desejado com o que o ALVO tem hoje (efetivo): linha de preco
  -- inalterada passa (editar OUTRA tela de quem ja tem preco nao e bloqueado). 42501 'preco_sem_delegacao: <chave>' (ASCII).
  PERFORM public._exige_delegacao_preco(
    (SELECT coalesce(jsonb_agg(jsonb_build_object('pagina', e.pagina, 'pode_ver', e.pode_ver, 'pode_editar', e.pode_editar)), '[]'::jsonb)
       FROM public._perm_efetiva(_user_id) e),
    _perms);

  -- Substitui atomicamente as exceções do usuário. DELETE e INSERT são statements SEPARADOS
  -- (mesma txn) — NÃO um CTE `WITH _del AS (DELETE…) INSERT…`: nesse formato o snapshot do
  -- comando não garante que o DELETE seja visível ao INSERT, colidindo com o índice único
  -- (user_id,pagina) quando a linha já existia. (Bug pego no teste txn; o set original também
  -- usava 2 statements.)
  DELETE FROM public.user_permissions WHERE user_id = _user_id;

  INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar)
  WITH incoming AS (
    SELECT p->>'pagina' AS pagina,
           COALESCE((p->>'pode_ver')::boolean, false) AS pode_ver,
           COALESCE((p->>'pode_editar')::boolean, false) AS pode_editar
    FROM jsonb_array_elements(COALESCE(_perms, '[]'::jsonb)) p
    WHERE NULLIF(p->>'pagina','') IS NOT NULL
      AND (COALESCE((p->>'pode_ver')::boolean, false) OR COALESCE((p->>'pode_editar')::boolean, false))
  ),
  -- Papel do usuário (base). Se não há papel, vazio → todo o incoming vira exceção (= comport. antigo).
  base AS (
    SELECT pp.pagina, pp.pode_ver, pp.pode_editar
    FROM public.papel_permissoes pp
    WHERE v_papel IS NOT NULL AND pp.papel_id = v_papel
  ),
  -- União das páginas tocadas nos dois lados. Uma página que o papel concede mas o cliente
  -- NÃO marcou precisa virar exceção NEGATIVA (linha com ver=false/editar=false) — senão o
  -- COALESCE de _perm_efetiva herdaria o papel de volta. Guardamos essas como linha explícita.
  keys AS (
    SELECT pagina FROM incoming UNION SELECT pagina FROM base
  ),
  resolved AS (
    SELECT k.pagina,
           COALESCE(i.pode_ver, false)    AS pode_ver,
           COALESCE(i.pode_editar, false) AS pode_editar,
           COALESCE(b.pode_ver, false)    AS base_ver,
           COALESCE(b.pode_editar, false) AS base_editar
    FROM keys k
    LEFT JOIN incoming i ON i.pagina = k.pagina
    LEFT JOIN base b     ON b.pagina = k.pagina
  ),
  -- Exceção = onde o desejado DIVERGE do papel. (Sem papel, base_* é false → tudo que é
  -- verdadeiro no cliente diverge, reproduzindo o insert-tudo antigo.)
  delta AS (
    SELECT pagina, pode_ver, pode_editar
    FROM resolved
    WHERE pode_ver IS DISTINCT FROM base_ver OR pode_editar IS DISTINCT FROM base_editar
  )
  SELECT _user_id, v_tenant, pagina, pode_ver, pode_editar FROM delta;
END;
$function$;

CREATE OR REPLACE FUNCTION public.salvar_papel(_id uuid, _tenant_id uuid, _nome text, _descricao text, _perms jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_id uuid; v_nome text;
BEGIN
  v_tenant := public._papel_tenant_autorizado(_tenant_id);
  v_nome := nullif(btrim(_nome), '');
  IF v_nome IS NULL THEN RAISE EXCEPTION 'Informe o nome do papel.' USING ERRCODE = 'P0001'; END IF;

  IF _id IS NULL THEN
    INSERT INTO public.papeis (tenant_id, nome, descricao)
    VALUES (v_tenant, v_nome, nullif(btrim(_descricao), ''))
    RETURNING id INTO v_id;
  ELSE
    -- Alvo tem que ser da loja resolvida (impede editar papel de outra loja).
    IF NOT EXISTS (SELECT 1 FROM public.papeis WHERE id = _id AND tenant_id = v_tenant) THEN
      RAISE EXCEPTION 'Papel não encontrado nesta loja';
    END IF;
    UPDATE public.papeis
       SET nome = v_nome, descricao = nullif(btrim(_descricao), '')
     WHERE id = _id AND tenant_id = v_tenant;
    v_id := _id;
  END IF;

  -- [preco delegacao] mesma trava de set_user_permissions: tenant_admin so concede/retira preco que ele proprio tem (compara com o papel hoje).
  PERFORM public._exige_delegacao_preco(
    (SELECT coalesce(jsonb_agg(jsonb_build_object('pagina', pp.pagina, 'pode_ver', pp.pode_ver, 'pode_editar', pp.pode_editar)), '[]'::jsonb)
       FROM public.papel_permissoes pp WHERE pp.papel_id = v_id),
    _perms);

  -- Substitui as permissões do papel atomicamente (delete + insert), como set_user_permissions.
  DELETE FROM public.papel_permissoes WHERE papel_id = v_id;
  INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar)
  SELECT v_id, v_tenant, p->>'pagina',
         COALESCE((p->>'pode_ver')::boolean, false),
         COALESCE((p->>'pode_editar')::boolean, false)
  FROM jsonb_array_elements(COALESCE(_perms, '[]'::jsonb)) p
  WHERE NULLIF(p->>'pagina','') IS NOT NULL
    AND (COALESCE((p->>'pode_ver')::boolean, false) OR COALESCE((p->>'pode_editar')::boolean, false));

  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'Já existe um papel com este nome nesta loja.' USING ERRCODE = 'P0001';
END;
$function$;

CREATE OR REPLACE FUNCTION public.aprovar_servico_mo(_modelo_id uuid, _linha_id uuid, _aprovado boolean, _motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  -- F5-3 Task 3: estado ANTERIOR da linha (para o evento "Mao de obra")
  v_aud_ok boolean := false; v_aud_a boolean; v_aud_m text; v_aud_s text; v_aud_tenant uuid;
  v_aud_de text; v_aud_para text;
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  -- F5-3 Task 3: fotografa a linha ANTES de decidir (aprovado, motivo, servico). Falha na captura = sem evento.
  BEGIN
    SELECT x.aprovado, x.motivo_reprovacao, COALESCE(c.nome, 'Geral (legado)'),
           (SELECT mm.tenant_id FROM public.modelos mm WHERE mm.id = _modelo_id)
      INTO v_aud_a, v_aud_m, v_aud_s, v_aud_tenant
      FROM public.modelo_servico_mo x
      LEFT JOIN public.categorias_terceirizado c ON c.id = x.categoria_terceirizado_id
     WHERE x.id = _linha_id AND x.modelo_id = _modelo_id;
    v_aud_ok := FOUND;
  EXCEPTION WHEN OTHERS THEN
    v_aud_ok := false;
  END;
  PERFORM public._aprovar_servico_mo_core(_modelo_id, _linha_id, _aprovado, _motivo);
  -- F5-3 Task 3: 1 evento "Mao de obra": "{servico}: aprovado/reprovado" (so se a decisao mudou). Protegido: nunca derruba o aprovar.
  BEGIN
    IF v_aud_ok AND v_aud_tenant IS NOT NULL THEN
      v_aud_de   := CASE WHEN v_aud_a IS TRUE THEN 'aprovado' WHEN v_aud_a IS FALSE THEN 'reprovado' ELSE 'pendente' END;
      v_aud_para := CASE WHEN _aprovado IS TRUE THEN 'aprovado' WHEN _aprovado IS FALSE THEN 'reprovado' ELSE 'pendente' END;
      IF v_aud_de IS DISTINCT FROM v_aud_para OR (_aprovado IS FALSE AND v_aud_m IS DISTINCT FROM _motivo) THEN
        PERFORM public._audit_evento_secao(_modelo_id, v_aud_tenant, 'Mão de obra', 'modelo_servico_mo',
          jsonb_build_object(v_aud_s || ': ' || v_aud_para,
            jsonb_strip_nulls(jsonb_build_object('de', v_aud_de, 'para', v_aud_para,
                                                 'motivo', CASE WHEN _aprovado IS FALSE THEN _motivo END))));
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o aprovar
  END;
END $function$;

CREATE OR REPLACE FUNCTION public.reprocessar_faltas_corte(_variante uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_lista uuid[];
  v_var uuid;
  r jsonb;
  v_proc int := 0;
  v_cads int := 0;
  v_metros numeric := 0;
  v_malf int := 0;
  v_adiadas int := 0;
  v_erros int := 0;
  v_restam int := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_tenant_admin() OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Apenas o administrador da loja pode reprocessar as faltas do corte.' USING ERRCODE = '42501';
  END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant IS NULL OR v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant — operação não permitida.' USING ERRCODE = '42501';
  END IF;
  IF _variante IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido vt WHERE vt.id = _variante AND vt.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Variante de tecido não encontrada nesta loja.' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('corte_tenant:' || v_tenant::text));

  SELECT COALESCE(array_agg(DISTINCT ctv.variante_tecido_id), ARRAY[]::uuid[]) INTO v_lista
    FROM public.cad cd
    JOIN public.cad_tecidos ct ON ct.cad_id = cd.id
    JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
   WHERE cd.tenant_id = v_tenant AND cd.enviado_corte
     AND (CASE WHEN jsonb_typeof(cd.deficit_corte) = 'array' THEN jsonb_array_length(cd.deficit_corte) > 0 ELSE false END)
     AND ctv.variante_tecido_id IS NOT NULL
     AND (_variante IS NULL OR ctv.variante_tecido_id = _variante);

  FOREACH v_var IN ARRAY v_lista LOOP
    BEGIN
      r := public._completar_deficit_corte_variante(v_tenant, v_var);
    EXCEPTION WHEN OTHERS THEN
      v_erros := v_erros + 1;
      RAISE WARNING 'reprocessar_faltas_corte: variante % com erro (%: %)', v_var, SQLSTATE, SQLERRM;
      CONTINUE;
    END;
    IF COALESCE((r->>'adiado')::boolean, false) OR COALESCE((r->>'ocupado')::boolean, false) THEN
      v_adiadas := v_adiadas + 1;
    ELSE
      v_proc := v_proc + 1;
    END IF;
    v_cads := v_cads + COALESCE((r->>'cads')::int, 0);
    v_metros := v_metros + COALESCE((r->>'metros')::numeric, 0);
    v_malf := v_malf + COALESCE((r->>'malformadas')::int, 0);
  END LOOP;

  SELECT count(*) INTO v_restam
    FROM public.cad cd
   WHERE cd.tenant_id = v_tenant AND cd.enviado_corte
     AND (CASE WHEN jsonb_typeof(cd.deficit_corte) = 'array' THEN jsonb_array_length(cd.deficit_corte) > 0 ELSE false END)
     AND (_variante IS NULL OR EXISTS (SELECT 1 FROM public.cad_tecidos ct
                                         JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
                                        WHERE ct.cad_id = cd.id AND ctv.variante_tecido_id = _variante));

  RETURN jsonb_build_object(
    'variantes', COALESCE(array_length(v_lista, 1), 0),
    'processadas', v_proc,
    'cads', v_cads,
    'metros', round(v_metros, 4),
    'malformadas', v_malf,
    'adiadas', v_adiadas,
    'erros', v_erros,
    'cads_com_falta', v_restam);
END;
$function$;

CREATE OR REPLACE FUNCTION public.integracao_gerar_json_confirmar(_acesso_id uuid, _entrega jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public._integracao_exige(true);
  v_ver boolean := public._pode_ver_custos();
  v_reserva public.integracao_acessos%ROWTYPE;
  v_reservados uuid[];
  v_produtos jsonb;
  v_ids uuid[];
  v_conf jsonb := '[]'::jsonb;
  v_conf_ids uuid[] := '{}'::uuid[];
  v_novos integer := 0;
  v_relidos integer := 0;
  v_agora timestamptz := now();
  v_desc integer;
  v_aus integer;
  r record;
BEGIN
  -- Gerar JSON, fase 2 (ESPELHO de _integracao_confirmar). So a reserva MANUAL desta loja, deste usuario, ainda reservada e
  -- com menos de 10 min (pega retry, reserva de outro usuario/loja, de chave da API e reserva velha).
  SELECT * INTO v_reserva FROM public.integracao_acessos a
   WHERE a.id = _acesso_id AND a.tenant_id = v_tenant AND a.chave_id IS NULL AND a.modo = 'manual' AND a.status = 'reservado'
     AND a.detalhe ->> 'usuario_id' = auth.uid()::text AND a.criado_em > now() - interval '10 minutes'
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'parametro_invalido', 'confirmados', '[]'::jsonb);
  END IF;
  -- mesma validacao do _integracao_confirmar (sem 22P02/22023 cru); _entrega tem de ser objeto
  IF _entrega IS NULL OR jsonb_typeof(_entrega) <> 'object'
     OR (_entrega ? 'produtos' AND jsonb_typeof(_entrega -> 'produtos') <> 'array') THEN
    RETURN jsonb_build_object('status', 'parametro_invalido', 'confirmados', '[]'::jsonb);
  END IF;
  v_produtos := coalesce(_entrega -> 'produtos', '[]'::jsonb);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_produtos) AS e(x)
              WHERE jsonb_typeof(e.x) IS DISTINCT FROM 'object'
                 OR jsonb_typeof(e.x -> 'modelo_id') IS DISTINCT FROM 'string'
                 OR NOT (e.x ->> 'modelo_id' ~* '^(\{[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}|[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})$')) THEN
    RETURN jsonb_build_object('status', 'parametro_invalido', 'confirmados', '[]'::jsonb);
  END IF;
  -- contadores das fotos: so numero inteiro em faixa conta; o resto vira 0 (sem 22P02/22003 cru)
  v_desc := CASE WHEN jsonb_typeof(_entrega -> 'fotos_descartadas') = 'number'
                 THEN CASE WHEN (_entrega ->> 'fotos_descartadas')::numeric BETWEEN 0 AND 2147483647
                           THEN trunc((_entrega ->> 'fotos_descartadas')::numeric)::integer ELSE 0 END
                 ELSE 0 END;
  v_aus := CASE WHEN jsonb_typeof(_entrega -> 'fotos_ausentes') = 'number'
                THEN CASE WHEN (_entrega ->> 'fotos_ausentes')::numeric BETWEEN 0 AND 2147483647
                          THEN trunc((_entrega ->> 'fotos_ausentes')::numeric)::integer ELSE 0 END
                ELSE 0 END;
  -- so os ids RESERVADOS na fase 1 (entrega INTERSECAO reserva)
  v_reservados := ARRAY(SELECT t.x::uuid FROM jsonb_array_elements_text(coalesce(v_reserva.detalhe -> 'produtos', '[]'::jsonb)) AS t(x));
  v_ids := ARRAY(SELECT DISTINCT (e.x ->> 'modelo_id')::uuid
                   FROM jsonb_array_elements(v_produtos) AS e(x)
                  WHERE (e.x ->> 'modelo_id')::uuid = ANY(v_reservados)
                  ORDER BY 1);
  PERFORM 1 FROM public.integracao_produtos ip
   WHERE ip.modelo_id = ANY(v_ids) AND ip.tenant_id = v_tenant ORDER BY ip.modelo_id FOR UPDATE;
  FOR r IN
    SELECT DISTINCT ON (ip.modelo_id) ip.id, ip.modelo_id, ip.estado, ip.assinatura, ip.integrado_em, ip.campos,
           e.x ->> 'assinatura' AS ass
      FROM jsonb_array_elements(v_produtos) AS e(x)
      JOIN public.integracao_produtos ip ON ip.modelo_id = (e.x ->> 'modelo_id')::uuid AND ip.tenant_id = v_tenant
     WHERE ip.modelo_id = ANY(v_ids)
     ORDER BY ip.modelo_id
  LOOP
    -- P-75 A conferida de novo (a permissao de custo pode ter caido entre as fases)
    IF 'preco_custo' = ANY(r.campos) AND NOT v_ver THEN
      CONTINUE;
    END IF;
    IF r.estado = 'integravel' AND r.assinatura = r.ass THEN
      UPDATE public.integracao_produtos
         SET estado = 'integrado', integrado_em = v_agora, integrado_chave_id = NULL, rev = rev + 1, atualizado_em = now()
       WHERE id = r.id;
      UPDATE public.integracao_linhas SET integrado_em = v_agora WHERE modelo_id = r.modelo_id;
      PERFORM public._integracao_logar(v_tenant, 'integrado', r.modelo_id,
        jsonb_build_object('manual', true, 'acesso_id', _acesso_id, 'novo', true), NULL::text);
      v_conf := v_conf || jsonb_build_array(jsonb_build_object('modelo_id', r.modelo_id, 'integrado_em', v_agora));
      v_conf_ids := v_conf_ids || r.modelo_id;
      v_novos := v_novos + 1;
    ELSIF r.estado = 'integrado' AND r.assinatura = r.ass THEN
      -- D3: reexportacao - nada muda (estado, integrado_em, rev, linhas); fica registrada no Log
      PERFORM public._integracao_logar(v_tenant, 'integrado', r.modelo_id,
        jsonb_build_object('manual', true, 'acesso_id', _acesso_id, 'reexportacao', true), NULL::text);
      v_conf := v_conf || jsonb_build_array(jsonb_build_object('modelo_id', r.modelo_id, 'integrado_em', r.integrado_em));
      v_conf_ids := v_conf_ids || r.modelo_id;
      v_relidos := v_relidos + 1;
    END IF;
  END LOOP;
  UPDATE public.integracao_acessos
     SET status = 'ok', produtos_entregues = v_novos + v_relidos,
         linhas = (SELECT count(*) FROM public.integracao_linhas l WHERE l.modelo_id = ANY(v_conf_ids)),
         detalhe = detalhe || jsonb_build_object('novos', v_novos, 'relidos', v_relidos,
                     'fotos_descartadas', v_desc, 'fotos_ausentes', v_aus, 'confirmados', to_jsonb(v_conf_ids)),
         concluido_em = now()
   WHERE id = _acesso_id;
  RETURN jsonb_build_object('status', 'ok', 'confirmados', v_conf, 'novos', v_novos, 'relidos', v_relidos);
END
$function$;

CREATE OR REPLACE FUNCTION public.salvar_plan_tecido_cards(_colecao_id uuid, _arvore jsonb, _rev_base integer, _cards jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.tenant_module_enabled('criacao') then
    raise exception 'Módulo criacao não habilitado para esta loja' using errcode='42501';
  end if;
  PERFORM public._exige_modulos('otb');  -- [modularidade P-253 A] Plan. Tecido faz parte do OTB
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_plan_tecido.
  PERFORM public._seg_exige_pagina('criacao_plan_tecido');
  return public._salvar_plan_tecido_cards_core(_colecao_id, _arvore, _rev_base, _cards);
end $function$;

CREATE OR REPLACE FUNCTION public.excluir_loja(_tenant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Apenas super_admin pode excluir uma loja' USING ERRCODE = '42501';
  END IF;
  IF _tenant_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = _tenant_id) THEN
    RAISE EXCEPTION 'Loja não encontrada';
  END IF;
  INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao)
  SELECT NULL, auth.uid(), (SELECT coalesce(nome, email) FROM public.users WHERE id = auth.uid()),
         'excluir', 'Loja', 'tenants', _tenant_id, 'Excluiu Loja "' || coalesce(t.nome, '') || '"'
  FROM public.tenants t WHERE t.id = _tenant_id;
  PERFORM public._wipe_tenant_core(_tenant_id, true);
  DELETE FROM public.tenants WHERE id = _tenant_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.excluir_papel(_id uuid, _tenant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_usos int;
BEGIN
  v_tenant := public._papel_tenant_autorizado(_tenant_id);
  IF NOT EXISTS (SELECT 1 FROM public.papeis WHERE id = _id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Papel não encontrado nesta loja';
  END IF;
  -- Guarda: não exclui papel EM USO (sem CASCADE silencioso p/ users.papel_id).
  SELECT count(*) INTO v_usos FROM public.users WHERE papel_id = _id;
  IF v_usos > 0 THEN
    RAISE EXCEPTION '% usuário(s) usam este papel — troque o papel deles antes de excluir.', v_usos
      USING ERRCODE = 'P0001';
  END IF;
  DELETE FROM public.papeis WHERE id = _id AND tenant_id = v_tenant; -- papel_permissoes cascateia
END;
$function$;

CREATE OR REPLACE FUNCTION public._salvar_oc_tecido_core(_oc_id uuid, _oc jsonb, _itens jsonb, _rev_base integer DEFAULT NULL::integer, _cq_rolos jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_oc_id uuid := _oc_id;
  v_status text := COALESCE(_oc->>'status', 'encomendado');
  v_recebido boolean := (_oc->>'status' = 'recebido');
  v_keep uuid[];
  v_num text;
  r jsonb;
BEGIN
  -- trava otimista (spec 2026-08-03)
  if _rev_base is not null then
    declare v_rev int;
    begin
      select rev into v_rev from public.ocs_tecido
        where id = _oc_id and (tenant_id = public.get_user_tenant_id() or public.is_super_admin())
        for update;
      if v_rev is distinct from _rev_base then
        raise exception 'conflito_versao: o registro foi salvo por outra pessoa'
          using errcode = 'P0409';
      end if;
    end;
  end if;

  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    JOIN public.artigos a ON a.id = (e->>'artigo_id')::uuid
    WHERE e->>'artigo_id' IS NOT NULL AND a.tenant_id IS DISTINCT FROM v_tenant
  ) THEN
    RAISE EXCEPTION 'Tecido de outra loja não pode ser adicionado à OC.';
  END IF;

  -- [entrada oc tecido] a colecao do OTB escolhida na Entrada tem de ser DESTA loja (a tela so manda o id que veio das sugestoes da propria loja). Chave ausente ou vazia = nada a
  -- validar. Recusa ANTES de gravar qualquer coisa (linha, itens, parcelas e rev ficam como estavam). Mensagem so ASCII.
  IF nullif(_oc->>'entrada_colecao_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.colecoes c WHERE c.id = nullif(_oc->>'entrada_colecao_id', '')::uuid AND c.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'entrada_colecao_invalida: colecao de outra loja ou inexistente' USING ERRCODE = 'P0001';
  END IF;

  IF v_oc_id IS NULL THEN
    v_num := _oc->>'numero_pedido';
    IF v_num IS NOT NULL AND v_num <> '' THEN
      WHILE EXISTS (SELECT 1 FROM public.ocs_tecido WHERE tenant_id = v_tenant AND numero_pedido = v_num) LOOP
        v_num := regexp_replace(v_num, '\d+$', lpad(((regexp_replace(v_num,'^.*\D',''))::bigint + 1)::text, 5, '0'));
      END LOOP;
    END IF;

    INSERT INTO public.ocs_tecido
      (tenant_id, numero_pedido, responsavel_id, responsavel_nome, empresa_id, representante_id,
       data_pedido, data_prevista_entrega, data_entrega, prazo_pagamento, quantidade_prazos,
       observacoes_entrega, observacoes_defeitos, anexo_pedido_url, modelo_sugerido_url, nf_url,
       parcelas_recebimento, valor_previsto_total, valor_real_total, status, data_nota_entrada,
       entrada, entrada_colecao_id, entrada_colecao, entrada_subcolecao, entrada_mes, entrada_ano)
    VALUES
      (v_tenant, v_num, (_oc->>'responsavel_id')::uuid, _oc->>'responsavel_nome',
       (_oc->>'empresa_id')::uuid, (_oc->>'representante_id')::uuid,
       (_oc->>'data_pedido')::date, (_oc->>'data_prevista_entrega')::date, (_oc->>'data_entrega')::date,
       _oc->>'prazo_pagamento', COALESCE((_oc->>'quantidade_prazos')::int, 1),
       _oc->>'observacoes_entrega', _oc->>'observacoes_defeitos', _oc->>'anexo_pedido_url',
       _oc->>'modelo_sugerido_url', _oc->>'nf_url', COALESCE(_oc->'parcelas_recebimento', '[]'::jsonb),
       COALESCE((_oc->>'valor_previsto_total')::numeric, 0), COALESCE((_oc->>'valor_real_total')::numeric, 0),
       'encomendado', NULLIF(_oc->>'data_nota_entrada', '')::date,
       nullif(btrim(_oc->>'entrada'), ''), nullif(_oc->>'entrada_colecao_id', '')::uuid, nullif(btrim(_oc->>'entrada_colecao'), ''),
       nullif(btrim(_oc->>'entrada_subcolecao'), ''), nullif(_oc->>'entrada_mes', '')::smallint, nullif(btrim(_oc->>'entrada_ano'), ''))
    RETURNING id INTO v_oc_id;

    INSERT INTO public.ocs_tecido_itens
      (oc_tecido_id, artigo_id, artigo_numero, variante_tecido_id, quantidade_pedida,
       quantidade_recebida, rendimento, cancelado, rolos_planejados, preco,
       cq_ok, cq_alerta_status, cq_observacao)
    SELECT v_oc_id, (e->>'artigo_id')::uuid, (e->>'artigo_numero')::int, (e->>'variante_tecido_id')::uuid,
           (e->>'quantidade_pedida')::numeric, (e->>'quantidade_recebida')::numeric,
           (e->>'rendimento')::numeric, COALESCE((e->>'cancelado')::boolean, false), e->'rolos_planejados',
           NULLIF(e->>'preco','')::numeric,
           -- [cq no salvar] chave ausente = default da coluna (item novo)
           COALESCE((e->>'cq_ok')::boolean, false),
           (CASE WHEN e ? 'cq_alerta' AND COALESCE((e->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status,
           NULLIF(e->>'cq_observacao','')
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    WHERE e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL;

    IF v_recebido THEN
      UPDATE public.ocs_tecido SET status = 'recebido' WHERE id = v_oc_id;
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.ocs_tecido
                   WHERE id = v_oc_id AND (tenant_id = v_tenant OR public.is_super_admin())) THEN
      RAISE EXCEPTION 'OC não encontrada ou sem permissão';
    END IF;
    -- [seg s6] (Reforco de seguranca S6, P-236 = D7 A) o Salvar NUNCA faz uma OC recebida voltar: so o "Desmarcar recebimento"
    -- (desmarcar_recebimento_oc*) desfaz o recebimento. Trava a linha (2 abas: B recebeu enquanto A editava -> A e recusado).
    IF (SELECT o.status FROM public.ocs_tecido o WHERE o.id = v_oc_id FOR UPDATE) = 'recebido'
       AND v_status IS DISTINCT FROM 'recebido' THEN
      RAISE EXCEPTION 'oc_recebida_so_desmarcar: OC recebida so volta a encomendada pelo Desmarcar recebimento' USING ERRCODE = 'P0001';
    END IF;

    v_keep := ARRAY(SELECT (e->>'id')::uuid FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
                    WHERE e->>'id' IS NOT NULL AND e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL);
    DELETE FROM public.ocs_tecido_itens WHERE oc_tecido_id = v_oc_id AND NOT (id = ANY(v_keep));

    FOR r IN SELECT e FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
             WHERE e->>'id' IS NOT NULL AND e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL
    LOOP
      UPDATE public.ocs_tecido_itens SET
        artigo_id = (r->>'artigo_id')::uuid,
        artigo_numero = (r->>'artigo_numero')::int,
        variante_tecido_id = (r->>'variante_tecido_id')::uuid,
        quantidade_pedida = (r->>'quantidade_pedida')::numeric,
        quantidade_recebida = (r->>'quantidade_recebida')::numeric,
        rendimento = (r->>'rendimento')::numeric,
        cancelado = COALESCE((r->>'cancelado')::boolean, false),
        rolos_planejados = r->'rolos_planejados',
        preco = NULLIF(r->>'preco','')::numeric,
        -- [cq no salvar] chave presente = grava; chave ausente = mantem (preserva a resolucao feita nos Alertas)
        cq_ok = CASE WHEN r ? 'cq_ok' THEN COALESCE((r->>'cq_ok')::boolean, cq_ok) ELSE cq_ok END,
        cq_alerta_status = CASE WHEN r ? 'cq_alerta'
          THEN (CASE WHEN COALESCE((r->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status
          ELSE cq_alerta_status END,
        cq_observacao = CASE WHEN r ? 'cq_observacao' THEN NULLIF(r->>'cq_observacao','') ELSE cq_observacao END
      WHERE id = (r->>'id')::uuid AND oc_tecido_id = v_oc_id;
    END LOOP;

    INSERT INTO public.ocs_tecido_itens
      (oc_tecido_id, artigo_id, artigo_numero, variante_tecido_id, quantidade_pedida,
       quantidade_recebida, rendimento, cancelado, rolos_planejados, preco,
       cq_ok, cq_alerta_status, cq_observacao)
    SELECT v_oc_id, (e->>'artigo_id')::uuid, (e->>'artigo_numero')::int, (e->>'variante_tecido_id')::uuid,
           (e->>'quantidade_pedida')::numeric, (e->>'quantidade_recebida')::numeric,
           (e->>'rendimento')::numeric, COALESCE((e->>'cancelado')::boolean, false), e->'rolos_planejados',
           NULLIF(e->>'preco','')::numeric,
           -- [cq no salvar] chave ausente = default da coluna (item novo)
           COALESCE((e->>'cq_ok')::boolean, false),
           (CASE WHEN e ? 'cq_alerta' AND COALESCE((e->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status,
           NULLIF(e->>'cq_observacao','')
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    WHERE e->>'id' IS NULL AND e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL;

    UPDATE public.ocs_tecido SET
      numero_pedido = _oc->>'numero_pedido',
      responsavel_id = (_oc->>'responsavel_id')::uuid,
      responsavel_nome = _oc->>'responsavel_nome',
      empresa_id = (_oc->>'empresa_id')::uuid,
      representante_id = (_oc->>'representante_id')::uuid,
      data_pedido = (_oc->>'data_pedido')::date,
      data_prevista_entrega = (_oc->>'data_prevista_entrega')::date,
      data_entrega = (_oc->>'data_entrega')::date,
      prazo_pagamento = _oc->>'prazo_pagamento',
      quantidade_prazos = COALESCE((_oc->>'quantidade_prazos')::int, 1),
      observacoes_entrega = _oc->>'observacoes_entrega',
      observacoes_defeitos = _oc->>'observacoes_defeitos',
      anexo_pedido_url = _oc->>'anexo_pedido_url',
      modelo_sugerido_url = _oc->>'modelo_sugerido_url',
      nf_url = _oc->>'nf_url',
      parcelas_recebimento = COALESCE(_oc->'parcelas_recebimento', '[]'::jsonb),
      valor_previsto_total = COALESCE((_oc->>'valor_previsto_total')::numeric, 0),
      valor_real_total = COALESCE((_oc->>'valor_real_total')::numeric, 0),
      data_nota_entrada = CASE WHEN _oc ? 'data_nota_entrada' THEN NULLIF(_oc->>'data_nota_entrada', '')::date ELSE data_nota_entrada END,  -- chave ausente (front antigo) = mantém
      entrada = CASE WHEN _oc ? 'entrada' THEN nullif(btrim(_oc->>'entrada'), '') ELSE entrada END,  -- [entrada oc tecido] chave ausente (aba velha, CQ de Tecido, OC do Plan. Tecido) = mantem; presente (null limpa) = grava
      entrada_colecao_id = CASE WHEN _oc ? 'entrada_colecao_id' THEN nullif(_oc->>'entrada_colecao_id', '')::uuid ELSE entrada_colecao_id END,
      entrada_colecao = CASE WHEN _oc ? 'entrada_colecao' THEN nullif(btrim(_oc->>'entrada_colecao'), '') ELSE entrada_colecao END,
      entrada_subcolecao = CASE WHEN _oc ? 'entrada_subcolecao' THEN nullif(btrim(_oc->>'entrada_subcolecao'), '') ELSE entrada_subcolecao END,
      entrada_mes = CASE WHEN _oc ? 'entrada_mes' THEN nullif(_oc->>'entrada_mes', '')::smallint ELSE entrada_mes END,
      entrada_ano = CASE WHEN _oc ? 'entrada_ano' THEN nullif(btrim(_oc->>'entrada_ano'), '') ELSE entrada_ano END,
      status = v_status
    WHERE id = v_oc_id;
  END IF;

  -- A OC dita o preço, mas o cadastro reflete o preço da OC MAIS RECENTE por variante (por
  -- data_pedido, depois created_at). Editar uma OC antiga NÃO muda o cadastro se há OC mais recente.
  UPDATE public.variantes_tecido vt SET preco = latest.preco
  FROM (
    SELECT DISTINCT ON (oti.variante_tecido_id) oti.variante_tecido_id, oti.preco
    FROM public.ocs_tecido_itens oti
    JOIN public.ocs_tecido oc ON oc.id = oti.oc_tecido_id
    WHERE oc.tenant_id = v_tenant
      AND oti.preco IS NOT NULL
      AND COALESCE(oti.cancelado, false) = false
      AND oti.variante_tecido_id IN (
        SELECT (e->>'variante_tecido_id')::uuid FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
        WHERE e->>'variante_tecido_id' IS NOT NULL
      )
    ORDER BY oti.variante_tecido_id, oc.data_pedido DESC NULLS LAST, oc.created_at DESC
  ) latest
  WHERE vt.id = latest.variante_tecido_id AND vt.tenant_id = v_tenant AND vt.preco IS DISTINCT FROM latest.preco;

  -- [cq no salvar] CQ dos itens de ROLO existentes desta OC (modo rolo): chave presente = grava, ausente = mantem.
  -- Restrito a item de um rolo cuja origem e item DESTA OC e da mesma loja; id de outra OC/loja nao casa (silencioso). Nao mexe em parcelas.
  IF _cq_rolos IS NOT NULL AND jsonb_typeof(_cq_rolos) = 'array' THEN
    FOR r IN SELECT e FROM jsonb_array_elements(_cq_rolos) e WHERE e->>'item_id' IS NOT NULL LOOP
      UPDATE public.ocs_tecido_itens oti SET
        cq_ok = CASE WHEN r ? 'cq_ok' THEN COALESCE((r->>'cq_ok')::boolean, oti.cq_ok) ELSE oti.cq_ok END,
        cq_alerta_status = CASE WHEN r ? 'cq_alerta'
          THEN (CASE WHEN COALESCE((r->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status
          ELSE oti.cq_alerta_status END,
        cq_observacao = CASE WHEN r ? 'cq_observacao' THEN NULLIF(r->>'cq_observacao','') ELSE oti.cq_observacao END
      WHERE oti.id = (r->>'item_id')::uuid
        AND EXISTS (
          SELECT 1 FROM public.ocs_tecido rolo
          JOIN public.ocs_tecido_itens orig ON orig.id = rolo.rolo_origem_item_id
          WHERE rolo.id = oti.oc_tecido_id
            AND rolo.is_rolo = true
            AND rolo.tenant_id = v_tenant
            AND orig.oc_tecido_id = v_oc_id
        );
    END LOOP;
  END IF;

  IF v_recebido THEN
    PERFORM public._recalcular_parcelas_core(v_oc_id, 'tecido');
  END IF;

  RETURN v_oc_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public._salvar_oc_aviamento_core(_oc_id uuid, _oc jsonb, _itens jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_oc_id uuid := _oc_id;
  v_status text := COALESCE(_oc->>'status', 'encomendado');
  v_recebido boolean := (_oc->>'status' = 'recebido');
  v_keep uuid[];
  v_num text;
  v_sem_cor text;
  r jsonb;
BEGIN
  -- trava otimista (spec 2026-08-03) — P0409 se outra pessoa salvou no meio. _rev_base null = bypass.
  IF _rev_base IS NOT NULL THEN
    DECLARE v_rev int;
    BEGIN
      SELECT rev INTO v_rev FROM public.ocs_aviamento
        WHERE id = _oc_id AND (tenant_id = public.get_user_tenant_id() OR public.is_super_admin())
        FOR UPDATE;
      IF v_rev IS DISTINCT FROM _rev_base THEN
        RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa'
          USING ERRCODE = 'P0409';
      END IF;
    END;
  END IF;

  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant';
  END IF;

  -- A3: itens não podem referenciar aviamento de outra loja (nem de outro fornecedor que
  -- não o da OC). Fecha item órfão/IDOR via payload forjado. (empresa_id da OC é validada
  -- pelo trigger enforce_empresa_tenant.)
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    JOIN public.aviamentos a ON a.id = (e->>'aviamento_id')::uuid
    WHERE e->>'aviamento_id' IS NOT NULL
      AND ( a.tenant_id IS DISTINCT FROM v_tenant
            OR ( (_oc->>'empresa_id') IS NOT NULL AND a.empresa_id IS NOT NULL
                 AND a.empresa_id IS DISTINCT FROM (_oc->>'empresa_id')::uuid ) )
  ) THEN
    RAISE EXCEPTION 'Aviamento de outra loja ou fornecedor não pode ser adicionado à OC.';
  END IF;

  -- Variante (se informada) tem de pertencer ao aviamento do MESMO item e à loja
  -- (espelha o vínculo cor-apelido de salvar_variantes_aviamento). LEFT JOIN p/ que
  -- id inexistente/forjado (va.id IS NULL) também caia no RAISE.
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    LEFT JOIN public.variantes_aviamento va ON va.id = (e->>'variante_aviamento_id')::uuid
    WHERE NULLIF(e->>'variante_aviamento_id','') IS NOT NULL
      AND ( va.id IS NULL
            OR va.aviamento_id IS DISTINCT FROM (e->>'aviamento_id')::uuid
            OR va.tenant_id IS DISTINCT FROM v_tenant )
  ) THEN
    RAISE EXCEPTION 'Variante não pertence ao aviamento informado (ou é de outra loja).';
  END IF;

  -- [leves L9 fin #8, P-206 A] preco da COMPRA no item: numero >= 0. Vazio/ausente = preco do cadastro (gravado abaixo).
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    WHERE e->>'aviamento_id' IS NOT NULL
      AND NULLIF(e->>'preco','') IS NOT NULL
      AND (e->>'preco')::numeric < 0
  ) THEN
    RAISE EXCEPTION 'oc_aviamento_preco_invalido: o preco do item nao pode ser negativo' USING ERRCODE = 'P0001';
  END IF;

  -- [leves L9 est #5, P-208 A] aviamento com 2+ cores (variantes) exige a cor no item. Vale para item NOVO e para item
  -- EDITADO neste save (aviamento, cor, quantidades, cancelado ou preco efetivo diferentes do gravado); item antigo sem cor
  -- e NAO mexido (legado, ex.: FRANJA 00003118 da Ave Rara) so ganha aviso na tela e nao trava o save do resto da OC.
  -- Item cancelado nao exige (nao entra no estoque). Mesma regra no front (src/lib/oc-aviamento-item.ts). Aqui o item nao
  -- tem cor no payload; se o gravado tinha cor, ja conta como editado - por isso o preco efetivo dos 2 lados e o geral.
  SELECT regexp_replace(COALESCE(a.codigo_nome, a.codigo, '?'), '[^ -~]', '?', 'g') INTO v_sem_cor
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) WITH ORDINALITY AS e(j, n)
    JOIN public.aviamentos a ON a.id = (e.j->>'aviamento_id')::uuid
    LEFT JOIN public.ocs_aviamento_itens s
      ON v_oc_id IS NOT NULL AND s.id = NULLIF(e.j->>'id','')::uuid AND s.oc_aviamento_id = v_oc_id
   WHERE NULLIF(e.j->>'variante_aviamento_id','') IS NULL
     AND NOT COALESCE((e.j->>'cancelado')::boolean, false)
     AND (SELECT count(*) FROM public.variantes_aviamento va WHERE va.aviamento_id = a.id) >= 2
     AND ( s.id IS NULL
           OR s.aviamento_id IS DISTINCT FROM a.id
           OR s.variante_aviamento_id IS NOT NULL
           OR COALESCE(s.cancelado, false)
           OR s.quantidade_pedida IS DISTINCT FROM (e.j->>'quantidade_pedida')::numeric
           OR s.quantidade_recebida IS DISTINCT FROM (e.j->>'quantidade_recebida')::numeric
           OR ( e.j ? 'preco'
                AND COALESCE(NULLIF(e.j->>'preco','')::numeric, a.preco) IS DISTINCT FROM COALESCE(s.preco, a.preco) ) )
   ORDER BY e.n
   LIMIT 1;
  IF v_sem_cor IS NOT NULL THEN
    RAISE EXCEPTION 'oc_aviamento_cor_obrigatoria: %', v_sem_cor USING ERRCODE = 'P0001';
  END IF;

  IF v_oc_id IS NULL THEN
    -- INSERT: cria como 'encomendado' (trigger não gera parcela), itens, depois status final.
    v_num := _oc->>'numero_pedido';
    IF v_num IS NOT NULL AND v_num <> '' THEN
      WHILE EXISTS (SELECT 1 FROM public.ocs_aviamento WHERE tenant_id = v_tenant AND numero_pedido = v_num) LOOP
        v_num := regexp_replace(v_num, '\d+$', lpad(((regexp_replace(v_num,'^.*\D',''))::bigint + 1)::text, 5, '0'));
      END LOOP;
    END IF;

    INSERT INTO public.ocs_aviamento
      (tenant_id, numero_pedido, responsavel_nome, empresa_id, representante_id, data_pedido, data_prevista_entrega,
       data_entrega, prazo_pagamento, quantidade_prazos, nf_url, parcelas_recebimento, status, data_nota_entrada)
    VALUES
      (v_tenant, v_num, _oc->>'responsavel_nome', (_oc->>'empresa_id')::uuid, (_oc->>'representante_id')::uuid,
       (_oc->>'data_pedido')::date, (_oc->>'data_prevista_entrega')::date, (_oc->>'data_entrega')::date,
       _oc->>'prazo_pagamento', COALESCE((_oc->>'quantidade_prazos')::int, 1), _oc->>'nf_url',
       COALESCE(_oc->'parcelas_recebimento', '[]'::jsonb), 'encomendado', NULLIF(_oc->>'data_nota_entrada', '')::date)
    RETURNING id INTO v_oc_id;

    -- [leves L9] preco: o da compra (payload) ou, vazio/ausente, o do cadastro de hoje (congelado no item): o da COR
    -- (variantes_aviamento.preco > 0) senao o geral do aviamento (P-216 A).
    INSERT INTO public.ocs_aviamento_itens
      (oc_aviamento_id, aviamento_id, variante_aviamento_id, quantidade_pedida, quantidade_recebida, cancelado, preco)
    SELECT v_oc_id, (e->>'aviamento_id')::uuid, NULLIF(e->>'variante_aviamento_id','')::uuid,
           (e->>'quantidade_pedida')::numeric,
           (e->>'quantidade_recebida')::numeric, COALESCE((e->>'cancelado')::boolean, false),
           COALESCE(NULLIF(e->>'preco','')::numeric,
                    (SELECT COALESCE(CASE WHEN va.preco > 0 THEN va.preco END, a.preco)
                       FROM public.aviamentos a
                       LEFT JOIN public.variantes_aviamento va
                         ON va.id = NULLIF(e->>'variante_aviamento_id','')::uuid AND va.aviamento_id = a.id
                      WHERE a.id = (e->>'aviamento_id')::uuid))
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    WHERE e->>'aviamento_id' IS NOT NULL;

    IF v_recebido THEN
      UPDATE public.ocs_aviamento SET status = 'recebido' WHERE id = v_oc_id;
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.ocs_aviamento
                   WHERE id = v_oc_id AND (tenant_id = v_tenant OR public.is_super_admin())) THEN
      RAISE EXCEPTION 'OC não encontrada ou sem permissão';
    END IF;
    -- [seg s6] (Reforco de seguranca S6, P-236 = D7 A) o Salvar NUNCA faz uma OC recebida voltar: so o "Desmarcar recebimento"
    -- (desmarcar_recebimento_oc*) desfaz o recebimento. Trava a linha (2 abas: B recebeu enquanto A editava -> A e recusado).
    IF (SELECT o.status FROM public.ocs_aviamento o WHERE o.id = v_oc_id FOR UPDATE) = 'recebido'
       AND v_status IS DISTINCT FROM 'recebido' THEN
      RAISE EXCEPTION 'oc_recebida_so_desmarcar: OC recebida so volta a encomendada pelo Desmarcar recebimento' USING ERRCODE = 'P0001';
    END IF;

    -- diff de itens por id (preserva ids). keep = ids enviados.
    v_keep := ARRAY(SELECT (e->>'id')::uuid FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
                    WHERE e->>'id' IS NOT NULL AND e->>'aviamento_id' IS NOT NULL);
    DELETE FROM public.ocs_aviamento_itens
      WHERE oc_aviamento_id = v_oc_id AND NOT (id = ANY(v_keep));

    -- [leves L9] preco: numero no payload = grava; chave presente vazia/nula OU aviamento trocado = preco do cadastro de
    -- hoje (o da COR > 0, senao o geral - P-216 A); chave AUSENTE (tela antiga) com o mesmo aviamento = mantem o gravado.
    FOR r IN SELECT e FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
             WHERE e->>'id' IS NOT NULL AND e->>'aviamento_id' IS NOT NULL
    LOOP
      UPDATE public.ocs_aviamento_itens it SET
        aviamento_id = (r->>'aviamento_id')::uuid,
        variante_aviamento_id = NULLIF(r->>'variante_aviamento_id','')::uuid,
        quantidade_pedida = (r->>'quantidade_pedida')::numeric,
        quantidade_recebida = (r->>'quantidade_recebida')::numeric,
        cancelado = COALESCE((r->>'cancelado')::boolean, false),
        preco = CASE
                  WHEN NULLIF(r->>'preco','') IS NOT NULL THEN (r->>'preco')::numeric
                  WHEN r ? 'preco' OR it.aviamento_id IS DISTINCT FROM (r->>'aviamento_id')::uuid
                    THEN (SELECT COALESCE(CASE WHEN va.preco > 0 THEN va.preco END, a.preco)
                            FROM public.aviamentos a
                            LEFT JOIN public.variantes_aviamento va
                              ON va.id = NULLIF(r->>'variante_aviamento_id','')::uuid AND va.aviamento_id = a.id
                           WHERE a.id = (r->>'aviamento_id')::uuid)
                  ELSE it.preco
                END
      WHERE it.id = (r->>'id')::uuid AND it.oc_aviamento_id = v_oc_id;
    END LOOP;

    INSERT INTO public.ocs_aviamento_itens
      (oc_aviamento_id, aviamento_id, variante_aviamento_id, quantidade_pedida, quantidade_recebida, cancelado, preco)
    SELECT v_oc_id, (e->>'aviamento_id')::uuid, NULLIF(e->>'variante_aviamento_id','')::uuid,
           (e->>'quantidade_pedida')::numeric,
           (e->>'quantidade_recebida')::numeric, COALESCE((e->>'cancelado')::boolean, false),
           COALESCE(NULLIF(e->>'preco','')::numeric,
                    (SELECT COALESCE(CASE WHEN va.preco > 0 THEN va.preco END, a.preco)
                       FROM public.aviamentos a
                       LEFT JOIN public.variantes_aviamento va
                         ON va.id = NULLIF(e->>'variante_aviamento_id','')::uuid AND va.aviamento_id = a.id
                      WHERE a.id = (e->>'aviamento_id')::uuid))
    FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
    WHERE e->>'id' IS NULL AND e->>'aviamento_id' IS NOT NULL;

    -- update da OC (dispara o trigger já com itens corretos)
    UPDATE public.ocs_aviamento SET
      numero_pedido = _oc->>'numero_pedido',
      responsavel_nome = _oc->>'responsavel_nome',
      empresa_id = (_oc->>'empresa_id')::uuid,
      representante_id = (_oc->>'representante_id')::uuid,
      data_pedido = (_oc->>'data_pedido')::date,
      data_prevista_entrega = (_oc->>'data_prevista_entrega')::date,
      data_entrega = (_oc->>'data_entrega')::date,
      prazo_pagamento = _oc->>'prazo_pagamento',
      quantidade_prazos = COALESCE((_oc->>'quantidade_prazos')::int, 1),
      nf_url = _oc->>'nf_url',
      parcelas_recebimento = COALESCE(_oc->'parcelas_recebimento', '[]'::jsonb),
      data_nota_entrada = CASE WHEN _oc ? 'data_nota_entrada' THEN NULLIF(_oc->>'data_nota_entrada', '')::date ELSE data_nota_entrada END,  -- chave ausente (front antigo) = mantém
      status = v_status
    WHERE id = v_oc_id;
  END IF;

  -- Recalcula parcelas quando recebida (preserva pagas; o trigger não regenera se já existe).
  IF v_recebido THEN
    PERFORM public._recalcular_parcelas_core(v_oc_id, 'aviamento');
  END IF;

  RETURN v_oc_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.salvar_oc_etiqueta(_oc_id uuid, _oc jsonb, _itens jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_oc_id uuid := _oc_id;
  v_status text := COALESCE(_oc->>'status', 'encomendado');
  v_recebido boolean := (_oc->>'status' = 'recebido');
  v_keep uuid[];
  v_num text;
  r jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  IF NOT public.tenant_module_enabled('entrada_saida') THEN
    RAISE EXCEPTION 'Módulo entrada_saida não habilitado' USING ERRCODE='42501';
  END IF;
  -- [seg s3a] permissao de PAGINA no servidor (Reforco de seguranca S3a, P-231 = D2 A): exige EDITAR entrada_oc_insumo.
  PERFORM public._seg_exige_pagina('entrada_oc_insumo');
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant';
  END IF;

  -- trava otimista (Fase 3) — P0409 se outra pessoa salvou no meio. _rev_base null = bypass.
  IF _rev_base IS NOT NULL THEN
    DECLARE v_rev int;
    BEGIN
      SELECT rev INTO v_rev FROM public.ocs_etiqueta
        WHERE id = _oc_id AND (tenant_id = v_tenant OR public.is_super_admin())
        FOR UPDATE;
      IF v_rev IS DISTINCT FROM _rev_base THEN
        RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa'
          USING ERRCODE = 'P0409';
      END IF;
    END;
  END IF;

  -- itens só de insumo da loja (IDOR)
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
    JOIN public.etiquetas et ON et.id = (e->>'etiqueta_id')::uuid
    WHERE e->>'etiqueta_id' IS NOT NULL AND et.tenant_id IS DISTINCT FROM v_tenant
  ) THEN
    RAISE EXCEPTION 'Insumo de outra loja não pode ser adicionado à OC.';
  END IF;

  -- [camada C1 / P-77 A] estado completo VAZIO com itens no servidor = recusa (nada e apagado), a nao ser com a marca
  -- explicita "apagar tudo" (_oc->'_apagar_itens' = true; a tela so manda depois do "Apagar todos os N itens?").
  IF _oc_id IS NOT NULL
     AND (CASE jsonb_typeof(COALESCE(_itens, '[]'::jsonb)) WHEN 'array' THEN jsonb_array_length(COALESCE(_itens, '[]'::jsonb)) = 0 ELSE false END)
     AND COALESCE(_oc->>'_apagar_itens', '') <> 'true'
     AND EXISTS (SELECT 1 FROM public.ocs_etiqueta o JOIN public.ocs_etiqueta_itens i ON i.oc_etiqueta_id = o.id
                  WHERE o.id = _oc_id AND (o.tenant_id = v_tenant OR public.is_super_admin())) THEN
    RAISE EXCEPTION 'estado_vazio_recusado: itens_oc %',
      (SELECT count(*) FROM public.ocs_etiqueta_itens WHERE oc_etiqueta_id = _oc_id) USING ERRCODE = 'P0001';
  END IF;
  IF v_oc_id IS NULL THEN
    v_num := _oc->>'numero_pedido';
    IF v_num IS NOT NULL AND v_num <> '' THEN
      WHILE EXISTS (SELECT 1 FROM public.ocs_etiqueta WHERE tenant_id = v_tenant AND numero_pedido = v_num) LOOP
        v_num := regexp_replace(v_num, '\d+$', lpad(((regexp_replace(v_num,'^.*\D',''))::bigint + 1)::text, 5, '0'));
      END LOOP;
    END IF;

    INSERT INTO public.ocs_etiqueta
      (tenant_id, numero_pedido, responsavel_nome, empresa_id, representante_id, data_pedido, data_prevista_entrega,
       data_entrega, prazo_pagamento, quantidade_prazos, nf_url, nfs, parcelas_recebimento, status, data_nota_entrada)
    VALUES
      (v_tenant, v_num, _oc->>'responsavel_nome', (_oc->>'empresa_id')::uuid, (_oc->>'representante_id')::uuid,
       (_oc->>'data_pedido')::date, (_oc->>'data_prevista_entrega')::date, (_oc->>'data_entrega')::date,
       _oc->>'prazo_pagamento', COALESCE((_oc->>'quantidade_prazos')::int,1), _oc->>'nf_url',
       COALESCE(_oc->'nfs','[]'::jsonb), COALESCE(_oc->'parcelas_recebimento','[]'::jsonb), 'encomendado',
       NULLIF(_oc->>'data_nota_entrada', '')::date)
    RETURNING id INTO v_oc_id;

    INSERT INTO public.ocs_etiqueta_itens
      (oc_etiqueta_id, etiqueta_id, variante_etiqueta_id, quantidade_pedida, quantidade_recebida, preco, cancelado)
    SELECT v_oc_id, (e->>'etiqueta_id')::uuid, NULLIF(e->>'variante_etiqueta_id','')::uuid,
           (e->>'quantidade_pedida')::numeric, (e->>'quantidade_recebida')::numeric,
           NULLIF(e->>'preco','')::numeric, COALESCE((e->>'cancelado')::boolean,false)
    FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
    WHERE e->>'etiqueta_id' IS NOT NULL;

    IF v_recebido THEN UPDATE public.ocs_etiqueta SET status = 'recebido' WHERE id = v_oc_id; END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.ocs_etiqueta WHERE id = v_oc_id AND (tenant_id = v_tenant OR public.is_super_admin())) THEN
      RAISE EXCEPTION 'OC não encontrada ou sem permissão';
    END IF;
    -- [seg s6] (Reforco de seguranca S6, P-236 = D7 A) o Salvar NUNCA faz uma OC recebida voltar: so o "Desmarcar recebimento"
    -- (desmarcar_recebimento_oc*) desfaz o recebimento. Trava a linha (2 abas: B recebeu enquanto A editava -> A e recusado).
    IF (SELECT o.status FROM public.ocs_etiqueta o WHERE o.id = v_oc_id FOR UPDATE) = 'recebido'
       AND v_status IS DISTINCT FROM 'recebido' THEN
      RAISE EXCEPTION 'oc_recebida_so_desmarcar: OC recebida so volta a encomendada pelo Desmarcar recebimento' USING ERRCODE = 'P0001';
    END IF;

    v_keep := ARRAY(SELECT (e->>'id')::uuid FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
                    WHERE e->>'id' IS NOT NULL AND e->>'etiqueta_id' IS NOT NULL);
    DELETE FROM public.ocs_etiqueta_itens WHERE oc_etiqueta_id = v_oc_id AND NOT (id = ANY(v_keep));

    FOR r IN SELECT e FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
             WHERE e->>'id' IS NOT NULL AND e->>'etiqueta_id' IS NOT NULL
    LOOP
      UPDATE public.ocs_etiqueta_itens SET
        etiqueta_id = (r->>'etiqueta_id')::uuid,
        variante_etiqueta_id = NULLIF(r->>'variante_etiqueta_id','')::uuid,
        quantidade_pedida = (r->>'quantidade_pedida')::numeric,
        quantidade_recebida = (r->>'quantidade_recebida')::numeric,
        preco = NULLIF(r->>'preco','')::numeric,
        cancelado = COALESCE((r->>'cancelado')::boolean,false)
      WHERE id = (r->>'id')::uuid AND oc_etiqueta_id = v_oc_id;
    END LOOP;

    INSERT INTO public.ocs_etiqueta_itens
      (oc_etiqueta_id, etiqueta_id, variante_etiqueta_id, quantidade_pedida, quantidade_recebida, preco, cancelado)
    SELECT v_oc_id, (e->>'etiqueta_id')::uuid, NULLIF(e->>'variante_etiqueta_id','')::uuid,
           (e->>'quantidade_pedida')::numeric, (e->>'quantidade_recebida')::numeric,
           NULLIF(e->>'preco','')::numeric, COALESCE((e->>'cancelado')::boolean,false)
    FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
    WHERE e->>'id' IS NULL AND e->>'etiqueta_id' IS NOT NULL;

    UPDATE public.ocs_etiqueta SET
      numero_pedido = _oc->>'numero_pedido',
      responsavel_nome = _oc->>'responsavel_nome',
      empresa_id = (_oc->>'empresa_id')::uuid,
      representante_id = (_oc->>'representante_id')::uuid,
      data_pedido = (_oc->>'data_pedido')::date,
      data_prevista_entrega = (_oc->>'data_prevista_entrega')::date,
      data_entrega = (_oc->>'data_entrega')::date,
      prazo_pagamento = _oc->>'prazo_pagamento',
      quantidade_prazos = COALESCE((_oc->>'quantidade_prazos')::int,1),
      nf_url = _oc->>'nf_url',
      nfs = COALESCE(_oc->'nfs','[]'::jsonb),
      parcelas_recebimento = COALESCE(_oc->'parcelas_recebimento','[]'::jsonb),
      data_nota_entrada = CASE WHEN _oc ? 'data_nota_entrada' THEN NULLIF(_oc->>'data_nota_entrada', '')::date ELSE data_nota_entrada END,  -- chave ausente (front antigo) = mantém
      status = v_status
    WHERE id = v_oc_id;
  END IF;

  IF v_recebido THEN PERFORM public.recalcular_parcelas_etiqueta(v_oc_id); END IF;
  RETURN v_oc_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reset_loja(_tenant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Apenas super_admin pode resetar uma loja' USING ERRCODE = '42501';
  END IF;
  IF _tenant_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = _tenant_id) THEN
    RAISE EXCEPTION 'Loja não encontrada';
  END IF;
  PERFORM public._wipe_tenant_core(_tenant_id, false);
  PERFORM public._seed_tenant_defaults(_tenant_id);
  INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao)
  SELECT NULL, auth.uid(), (SELECT coalesce(nome, email) FROM public.users WHERE id = auth.uid()),
         'resetar', 'Loja', 'tenants', _tenant_id, 'Resetou Loja "' || coalesce(t.nome, '') || '"'
  FROM public.tenants t WHERE t.id = _tenant_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.regerar_skus_loja_aplicar(_tenant_id uuid, _itens jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c_teto constant integer := 50;
  v_it jsonb;
  v_r jsonb;
  v_resultados jsonb := '[]'::jsonb;
  v_trilhas jsonb := '{}'::jsonb;
  v_gravados integer := 0;
  v_desatualizados integer := 0;
  v_pulados integer := 0;
  v_erros integer := 0;
  v_nome text;
BEGIN
  PERFORM public._regerar_guarda_admin(_tenant_id);
  IF _itens IS NULL OR jsonb_typeof(_itens) <> 'array' OR jsonb_array_length(_itens) = 0 OR jsonb_array_length(_itens) > c_teto
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(_itens) AS x(value)
                 WHERE jsonb_typeof(x.value) <> 'object'
                    OR jsonb_typeof(x.value -> 'modelo_id') IS DISTINCT FROM 'string'
                    OR lower(x.value ->> 'modelo_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    OR jsonb_typeof(x.value -> 'assinatura') IS DISTINCT FROM 'string')
     OR (SELECT count(*) FROM jsonb_array_elements(_itens)) <>
        (SELECT count(DISTINCT lower(x.value ->> 'modelo_id')) FROM jsonb_array_elements(_itens) AS x(value)) THEN
    RAISE EXCEPTION 'itens_invalidos: envie de 1 a 50 produtos, sem repetir' USING ERRCODE = 'P0001';
  END IF;
  FOR v_it IN SELECT x.value FROM jsonb_array_elements(_itens) WITH ORDINALITY AS x(value, n) ORDER BY x.n LOOP
    -- Savepoint por produto: o erro de um nao derruba os outros da pagina. (statement_timeout NAO e capturado por OTHERS:
    -- aborta a pagina inteira, que o front reenvia menor - a aplicacao e idempotente.)
    BEGIN
      v_r := public._regerar_skus_aplicar_item(_tenant_id, (v_it ->> 'modelo_id')::uuid, v_it ->> 'assinatura');
    EXCEPTION
      WHEN SQLSTATE 'P0409' THEN
        v_r := jsonb_build_object('modelo_id', v_it ->> 'modelo_id', 'estado', 'desatualizado');
      WHEN OTHERS THEN
        v_r := jsonb_build_object('modelo_id', v_it ->> 'modelo_id', 'estado', 'erro', 'codigo', SQLSTATE, 'detalhe', left(SQLERRM, 200));
    END;
    IF v_r ->> 'estado' = 'gravado' THEN
      v_gravados := v_gravados + 1;
      v_trilhas := v_trilhas || jsonb_build_object(
        coalesce(v_r ->> 'nome', 'produto') || ' (' || coalesce(nullif(v_r ->> 'ref', ''), 'sem REF') || ') #' || left(v_r ->> 'modelo_id', 8),
        v_r -> 'trilha');
    ELSIF v_r ->> 'estado' = 'desatualizado' THEN
      v_desatualizados := v_desatualizados + 1;
    ELSIF v_r ->> 'estado' = 'pulado' THEN
      v_pulados := v_pulados + 1;
    ELSE
      v_erros := v_erros + 1;
    END IF;
    v_resultados := v_resultados || jsonb_build_array(v_r - 'trilha');
  END LOOP;
  IF v_gravados > 0 THEN
    SELECT coalesce(u.nome, u.email) INTO v_nome FROM public.users u WHERE u.id = auth.uid();
    INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados)
    VALUES (_tenant_id, auth.uid(), v_nome, 'regerar_skus_loja', 'SKU', 'modelo_skus', NULL,
            format('Regerou os SKUs de %s produto(s) (lote da loja)', v_gravados), v_trilhas);
  END IF;
  RETURN jsonb_build_object('resultados', v_resultados, 'gravados', v_gravados, 'desatualizados', v_desatualizados,
                            'pulados', v_pulados, 'erros', v_erros);
END
$function$;

DROP FUNCTION IF EXISTS public._audit_oc_itens_excluida(text, uuid);
DROP FUNCTION IF EXISTS public._audit_oc_itens_registrar(text, uuid, jsonb);
DROP FUNCTION IF EXISTS public._audit_oc_itens_foto(text, uuid);
DROP FUNCTION IF EXISTS public._audit_perms_dif(jsonb, jsonb);
DROP FUNCTION IF EXISTS public._audit_perms_snap(text, uuid);

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.set_user_permissions(uuid,uuid,jsonb)', '9a0cc89cec2f843ab2a5bf408cafecdf'),
      ('public.salvar_papel(uuid,uuid,text,text,jsonb)', 'ede0d4ad42c0f8f772207aae18e4b670'),
      ('public.aprovar_servico_mo(uuid,uuid,boolean,text)', '48667b282196830bcb132db561782b84'),
      ('public.reprocessar_faltas_corte(uuid)', '37f6c5bd58a024be901140fc70907e3e'),
      ('public.integracao_gerar_json_confirmar(uuid,jsonb)', 'e53973ef946a10dded322143f036508d'),
      ('public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)', '0c73eaa77e731f0d92eec26795dace48'),
      ('public.excluir_loja(uuid)', '59233923358161cf99c1733e3d118570'),
      ('public.excluir_papel(uuid,uuid)', '3b6376d53c933686047397b68885b4d8'),
      ('public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)', 'f16794002460b3229e41bbb47c9e765a'),
      ('public._salvar_oc_aviamento_core(uuid,jsonb,jsonb,integer)', 'b00e6c195035f4588f492e306c4ca536'),
      ('public.salvar_oc_etiqueta(uuid,jsonb,jsonb,integer)', 'ad6c775a57fedcc38fb6711af63237c8'),
      ('public.reset_loja(uuid)', '32cebd6e81bf0ce0d2bd2235c3ac7e3b'),
      ('public.regerar_skus_loja_aplicar(uuid,jsonb)', '90bed8b60f62326056025ec451a33ceb')
    ) AS x(sig, antes) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) <> r.antes THEN
      RAISE EXCEPTION 'audg640d_pos: % nao voltou ao texto de antes', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public._audit_perms_snap(text,uuid)') IS NOT NULL OR to_regprocedure('public._audit_perms_dif(jsonb,jsonb)') IS NOT NULL
     OR to_regprocedure('public._audit_oc_itens_foto(text,uuid)') IS NOT NULL OR to_regprocedure('public._audit_oc_itens_registrar(text,uuid,jsonb)') IS NOT NULL
     OR to_regprocedure('public._audit_oc_itens_excluida(text,uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'audg640d_pos: as auxiliares continuam' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
