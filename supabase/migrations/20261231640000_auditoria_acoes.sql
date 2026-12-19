-- Auditoria global (Deploy B, Task 3, parte 2 de 2): as ACOES gravadas pela PROPRIA funcao (as que o gatilho de campo nao enxerga ou enxergaria em pedacos). Troca EXATA de texto de 7 funcoes + 2 auxiliares NOVAS.
--   set_user_permissions  - apaga e regrava as linhas do usuario: o gatilho de user_permissions fica calado SO ali dentro (app.audit_silencio) e a funcao grava UM registro CRITICO `editou`
--                           "Alterou permissoes de <nome>: +N, -M[, ~K]" com {pagina:{de,para}} (de 'sem acesso' | 'ver' | 'editar' | 'ver e editar'). Sem mudanca = sem registro. Falha ao registrar = a funcao inteira volta.
--   salvar_papel          - idem para papeis + papel_permissoes: UM registro CRITICO `criou`/`editou` (entidade Papel; Nome/Descricao de->para e as paginas). Sem mudanca = sem registro.
--   aprovar_servico_mo    - o registro de secao `_audit_evento_secao` e SUBSTITUIDO por `_audit_acao` (nunca somado): o MESMO registro de hoje (card, loja, entidade, tabela, dados), agora com o verbo
--                           `aprovou`/`reprovou` e "Aprovou/Reprovou \"<servico>\"" na descricao.
--   reprocessar_faltas_corte - 1 registro-resumo `editou` "Faltas do corte" (nao ha o verbo "reprocessou" nos 32: o mais proximo e editou).
--   integracao_gerar_json_confirmar - 1 registro `editou` "Integracao" (nao ha "gerou" nos 32) com novos/relidos/fotos, so se entregou algum produto.
--   salvar_plan_tecido_cards - o Salvar da tela (o wrapper do core): 1 registro `salvou` "Plan. Tecido" com cards enviados/pulados, avisos e o id da foto de seguranca do estado de ANTES.
--   excluir_loja          - o INSERT direto em audit_log vira `_audit_acao('excluiu', ..., critica)`: o MESMO registro de hoje (acao 'excluir', entidade Loja, tabela tenants, sem loja, descricao "Excluiu Loja ...")
--                           com verbo, origem e autor. NAO trocadas (precisariam mudar a acao gravada, que a tela e o leitor usam como texto): reset_loja ('resetar') e regerar_skus_loja_aplicar ('regerar_skus_loja').
--   NAO trocada: otb_confirmar. Com o gatilho de colecoes (630000) o UPDATE de status ja sai com o verbo `confirmou_otb`; trocar a funcao duplicaria o registro (1 linha hoje = 1 linha depois).
--   Auxiliares NOVAS (EXECUTE so service_role; quem as chama sao as RPCs DEFINER acima): _audit_perms_snap(text,uuid) e _audit_perms_dif(jsonb,jsonb).
--   As 7 RPCs mantem a ACL de hoje (postgres, authenticated, service_role): o navegador as chama. NAO se copia o REVOKE da 620000.
-- ACCEPTED-MD5 (md5 do pg_get_functiondef):
--   public.set_user_permissions(uuid,uuid,jsonb)  ANTES 9a0cc89cec2f843ab2a5bf408cafecdf  DEPOIS 70169b8a893e7bf19ab0c4a6f19d6127
--   public.salvar_papel(uuid,uuid,text,text,jsonb)  ANTES ede0d4ad42c0f8f772207aae18e4b670  DEPOIS 4bb5049a62c38f58b1ab47b325270049
--   public.aprovar_servico_mo(uuid,uuid,boolean,text)  ANTES 48667b282196830bcb132db561782b84  DEPOIS a24f7bc06f94b9f5fbfa63ff9e33a822
--   public.reprocessar_faltas_corte(uuid)  ANTES 37f6c5bd58a024be901140fc70907e3e  DEPOIS 9040485ba243b3216c945366a193460c
--   public.integracao_gerar_json_confirmar(uuid,jsonb)  ANTES e53973ef946a10dded322143f036508d  DEPOIS f2c7b948efd447c7a9ce8849327f5266
--   public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)  ANTES 0c73eaa77e731f0d92eec26795dace48  DEPOIS 9e71aba7c5cb8a06adc6614799c43144
--   public.excluir_loja(uuid)  ANTES 59233923358161cf99c1733e3d118570  DEPOIS b67e0568e8d5de6572ff0c38ec20796f
--   public._audit_perms_snap(text,uuid)  ANTES (ausente: funcao NOVA)  DEPOIS d0d6a1776f74b84002fb3cfd10dc0f0b
--   public._audit_perms_dif(jsonb,jsonb)  ANTES (ausente: funcao NOVA)  DEPOIS 0f087083b54bb3879ee4ac0419125c72
-- Guarda: a 620000 esta viva (fn_audit md5 2b907aa7457ce5b39c94fa80b5f56ce1 e a _audit_acao no texto da 610000); cada funcao esta no ANTES ou no DEPOIS desta migration (idempotente; texto desconhecido = P0001 `audg640_texto`, NADA muda;
-- uma funcao nova que o 64o trocou = PARE e gere uma 645000). Aplicar com a 630000 viva (a ordem do deploy), mas ela nao e exigida. HORARIO LIVRE: so catalogo (CREATE OR REPLACE), sem lock de tabela.
-- ORDEM: depois da 630000. VOLTA (LIFO): 640000_down (devolve os 7 textos de antes e tira as 2 auxiliares) -> 630000_down. Com esta migration viva os _down ANTIGOS que fixam o md5 de uma destas 7 funcoes recusam
-- (20261211100000 preco_permissao_atacado_gate_backfill, 20261102100000 integracao_gerar_json, 20261231160000 e1_salvar_unico): rode o _down desta ANTES deles.
-- Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- Volta: supabase/rollback/20261231640000_auditoria_acoes_down.sql.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  IF to_regprocedure('public.fn_audit()') IS NULL OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'audg640_620: fn_audit/_audit_acao ausentes - aplique a 20261231610000 e a 20261231620000 antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.fn_audit()'))) <> '2b907aa7457ce5b39c94fa80b5f56ce1' THEN
    RAISE EXCEPTION 'audg640_620: fn_audit fora do texto da 20261231620000 - aplique a 620000 antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)'))) <> '216e0868db2e6f8e7b4b9888ebea3807' THEN
    RAISE EXCEPTION 'audg640_620: _audit_acao fora do texto da 20261231610000 - aplique a 610000 antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.set_user_permissions(uuid,uuid,jsonb)', '9a0cc89cec2f843ab2a5bf408cafecdf', '70169b8a893e7bf19ab0c4a6f19d6127'),
      ('public.salvar_papel(uuid,uuid,text,text,jsonb)', 'ede0d4ad42c0f8f772207aae18e4b670', '4bb5049a62c38f58b1ab47b325270049'),
      ('public.aprovar_servico_mo(uuid,uuid,boolean,text)', '48667b282196830bcb132db561782b84', 'a24f7bc06f94b9f5fbfa63ff9e33a822'),
      ('public.reprocessar_faltas_corte(uuid)', '37f6c5bd58a024be901140fc70907e3e', '9040485ba243b3216c945366a193460c'),
      ('public.integracao_gerar_json_confirmar(uuid,jsonb)', 'e53973ef946a10dded322143f036508d', 'f2c7b948efd447c7a9ce8849327f5266'),
      ('public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)', '0c73eaa77e731f0d92eec26795dace48', '9e71aba7c5cb8a06adc6614799c43144'),
      ('public.excluir_loja(uuid)', '59233923358161cf99c1733e3d118570', 'b67e0568e8d5de6572ff0c38ec20796f')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'audg640_texto: % nao existe - nada foi mudado', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'audg640_texto: % com texto desconhecido (md5 %) - nada foi mudado', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES ('public._audit_perms_snap(text,uuid)', 'd0d6a1776f74b84002fb3cfd10dc0f0b'), ('public._audit_perms_dif(jsonb,jsonb)', '0f087083b54bb3879ee4ac0419125c72')) AS x(sig, depois) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure(r.sig))) <> r.depois THEN
      RAISE EXCEPTION 'audg640_texto: % ja existe com texto desconhecido - nada foi mudado', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- as 2 auxiliares NOVAS
CREATE OR REPLACE FUNCTION public._audit_perms_snap(_tipo text, _id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_out jsonb;
BEGIN
  -- Foto das permissoes de UM usuario (as que ele tem de verdade: excecao dele ou o papel) ou de UM papel, no formato {pagina: 'ver' | 'editar' | 'ver e editar'}.
  -- Pagina sem nenhum acesso nao entra. So a auditoria usa: tira a foto antes e depois e a _audit_perms_dif compara.
  IF _tipo = 'usuario' THEN
    SELECT coalesce(jsonb_object_agg(e.pagina, CASE WHEN e.pode_ver AND e.pode_editar THEN 'ver e editar' WHEN e.pode_editar THEN 'editar' ELSE 'ver' END), '{}'::jsonb)
      INTO v_out FROM public._perm_efetiva(_id) e;
  ELSIF _tipo = 'papel' THEN
    SELECT coalesce(jsonb_object_agg(pp.pagina, CASE WHEN pp.pode_ver AND pp.pode_editar THEN 'ver e editar' WHEN pp.pode_editar THEN 'editar' ELSE 'ver' END), '{}'::jsonb)
      INTO v_out FROM public.papel_permissoes pp WHERE pp.papel_id = _id AND (pp.pode_ver OR pp.pode_editar);
  ELSE
    v_out := '{}'::jsonb;
  END IF;
  RETURN v_out;
END
$function$;

CREATE OR REPLACE FUNCTION public._audit_perms_dif(_antes jsonb, _depois jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_out jsonb;
BEGIN
  -- Compara 2 fotos de permissoes (_audit_perms_snap): so as paginas que mudaram, {pagina: {de, para}}; pagina fora da foto = 'sem acesso'. Pura: so olha os argumentos.
  SELECT coalesce(jsonb_object_agg(k.pagina, jsonb_build_object('de', coalesce(_antes ->> k.pagina, 'sem acesso'), 'para', coalesce(_depois ->> k.pagina, 'sem acesso'))), '{}'::jsonb)
    INTO v_out
    FROM (SELECT jsonb_object_keys(CASE WHEN jsonb_typeof(_antes) = 'object' THEN _antes ELSE '{}'::jsonb END) AS pagina
          UNION
          SELECT jsonb_object_keys(CASE WHEN jsonb_typeof(_depois) = 'object' THEN _depois ELSE '{}'::jsonb END)) k
   WHERE coalesce(_antes ->> k.pagina, 'sem acesso') IS DISTINCT FROM coalesce(_depois ->> k.pagina, 'sem acesso');
  RETURN v_out;
END
$function$;

REVOKE EXECUTE ON FUNCTION public._audit_perms_snap(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_perms_snap(text, uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_perms_dif(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_perms_dif(jsonb, jsonb) TO service_role;

-- as 7 funcoes trocadas (CREATE OR REPLACE preserva a ACL: postgres + authenticated + service_role)
CREATE OR REPLACE FUNCTION public.set_user_permissions(_user_id uuid, _tenant_id uuid, _perms jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_papel uuid; v_antes jsonb; v_depois jsonb; v_dif jsonb; v_nome text; v_sil text; v_mais int; v_menos int; v_muda int;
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
  -- [auditoria global, D6/D7] o DELETE + INSERT abaixo apaga e regrava as linhas do usuario: vira UM registro de secao (no fim), nao 1 linha de gatilho por pagina.
  -- A foto de ANTES, e o gatilho de user_permissions calado SO aqui dentro (o valor de antes da chave volta no fim).
  v_antes := public._audit_perms_snap('usuario', _user_id);
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN 'user_permissions' ELSE v_sil || ',user_permissions' END, true);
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

  -- [auditoria global] devolve a chave, tira a foto de DEPOIS e grava UM registro CRITICO (a falha em registrar RECUSA a funcao inteira: auditoria_obrigatoria). Sem mudanca = sem registro.
  PERFORM set_config('app.audit_silencio', v_sil, true);
  v_depois := public._audit_perms_snap('usuario', _user_id);
  v_dif := public._audit_perms_dif(v_antes, v_depois);
  IF v_dif <> '{}'::jsonb THEN
    SELECT count(*) FILTER (WHERE e.value ->> 'de' = 'sem acesso'),
           count(*) FILTER (WHERE e.value ->> 'para' = 'sem acesso'),
           count(*) FILTER (WHERE e.value ->> 'de' <> 'sem acesso' AND e.value ->> 'para' <> 'sem acesso')
      INTO v_mais, v_menos, v_muda FROM jsonb_each(v_dif) e;
    SELECT coalesce(nome, email) INTO v_nome FROM public.users WHERE id = _user_id;
    PERFORM public._audit_acao('editou', 'Permissões de Usuário', 'user_permissions', _user_id, v_tenant,
      'Alterou permissões de ' || coalesce(v_nome, '?') || ': +' || v_mais || ', -' || v_menos || CASE WHEN v_muda > 0 THEN ', ~' || v_muda ELSE '' END,
      v_dif, true);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.salvar_papel(_id uuid, _tenant_id uuid, _nome text, _descricao text, _perms jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_id uuid; v_nome text; v_novo boolean := (_id IS NULL); v_nome_ant text; v_desc_ant text; v_desc text; v_antes jsonb; v_depois jsonb; v_dif jsonb; v_dados jsonb; v_sil text; v_mais int; v_menos int; v_muda int;
BEGIN
  v_tenant := public._papel_tenant_autorizado(_tenant_id);
  v_nome := nullif(btrim(_nome), '');
  IF v_nome IS NULL THEN RAISE EXCEPTION 'Informe o nome do papel.' USING ERRCODE = 'P0001'; END IF;

  -- [auditoria global, D6/D7] salvar o papel grava o papel (no lugar) E apaga e regrava as paginas dele: vira UM registro (no fim). Os gatilhos de papeis e papel_permissoes ficam calados SO aqui dentro.
  v_desc := nullif(btrim(_descricao), '');
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN 'papeis,papel_permissoes' ELSE v_sil || ',papeis,papel_permissoes' END, true);
  IF _id IS NOT NULL THEN
    SELECT p.nome, p.descricao INTO v_nome_ant, v_desc_ant FROM public.papeis p WHERE p.id = _id AND p.tenant_id = v_tenant;
    v_antes := public._audit_perms_snap('papel', _id);
  ELSE
    v_antes := '{}'::jsonb;
  END IF;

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

  -- [auditoria global] devolve a chave e grava UM registro CRITICO: papel novo = `criou`; papel existente = `editou` so se mudou nome, descricao ou paginas.
  PERFORM set_config('app.audit_silencio', v_sil, true);
  v_depois := public._audit_perms_snap('papel', v_id);
  v_dif := public._audit_perms_dif(v_antes, v_depois);
  v_dados := v_dif;
  IF v_novo OR v_nome_ant IS DISTINCT FROM v_nome THEN
    v_dados := v_dados || jsonb_build_object('Nome', jsonb_build_object('de', v_nome_ant, 'para', v_nome));
  END IF;
  IF (v_novo AND v_desc IS NOT NULL) OR (NOT v_novo AND v_desc_ant IS DISTINCT FROM v_desc) THEN
    v_dados := v_dados || jsonb_build_object('Descrição', jsonb_build_object('de', v_desc_ant, 'para', v_desc));
  END IF;
  IF v_dados <> '{}'::jsonb THEN
    SELECT count(*) FILTER (WHERE e.value ->> 'de' = 'sem acesso'),
           count(*) FILTER (WHERE e.value ->> 'para' = 'sem acesso'),
           count(*) FILTER (WHERE e.value ->> 'de' <> 'sem acesso' AND e.value ->> 'para' <> 'sem acesso')
      INTO v_mais, v_menos, v_muda FROM jsonb_each(v_dif) e;
    PERFORM public._audit_acao(CASE WHEN v_novo THEN 'criou' ELSE 'editou' END, 'Papel', 'papeis', v_id, v_tenant,
      CASE WHEN v_novo THEN 'Criou o papel "' ELSE 'Alterou o papel "' END || v_nome || '"'
        || CASE WHEN v_dif <> '{}'::jsonb THEN ': +' || v_mais || ', -' || v_menos || CASE WHEN v_muda > 0 THEN ', ~' || v_muda ELSE '' END ELSE '' END,
      v_dados, true);
  END IF;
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
        -- [auditoria global] o MESMO registro de antes (mesmo card, loja, entidade, tabela e dados), agora com o VERBO e o nome do servico na descricao; _audit_acao SUBSTITUI _audit_evento_secao (nunca soma).
        PERFORM public._audit_acao(CASE v_aud_para WHEN 'aprovado' THEN 'aprovou' WHEN 'reprovado' THEN 'reprovou' ELSE 'editou' END,
          'Mão de obra', 'modelo_servico_mo', _modelo_id, v_aud_tenant,
          CASE v_aud_para WHEN 'aprovado' THEN 'Aprovou "' || v_aud_s || '"' WHEN 'reprovado' THEN 'Reprovou "' || v_aud_s || '"' ELSE 'Voltou a pendente "' || v_aud_s || '"' END,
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

  -- [auditoria global] 1 registro-resumo de quem reprocessou (as linhas de cad que o reprocesso mexer saem pelo gatilho de cad, como antes)
  PERFORM public._audit_acao('editou', 'Faltas do corte', 'cad', NULL, v_tenant, 'Reprocessou as faltas do corte',
    jsonb_build_object('Variantes', jsonb_build_object('para', COALESCE(array_length(v_lista, 1), 0)),
                       'Processadas', jsonb_build_object('para', v_proc),
                       'Cads', jsonb_build_object('para', v_cads),
                       'Metros', jsonb_build_object('para', round(v_metros, 4)),
                       'Adiadas', jsonb_build_object('para', v_adiadas),
                       'Erros', jsonb_build_object('para', v_erros),
                       'Cads com falta', jsonb_build_object('para', v_restam)));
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
  -- [auditoria global] 1 registro de quem gerou o JSON (so se entregou algum produto); o Log da Integracao (integracao_log) segue como esta
  IF v_novos + v_relidos > 0 THEN
    PERFORM public._audit_acao('editou', 'Integração', 'integracao_acessos', _acesso_id, v_tenant,
      'Gerou o JSON da Integração (' || (v_novos + v_relidos) || ' produto(s))',
      jsonb_build_object('Produtos novos', jsonb_build_object('para', v_novos),
                         'Produtos relidos', jsonb_build_object('para', v_relidos),
                         'Fotos descartadas', jsonb_build_object('para', v_desc),
                         'Fotos ausentes', jsonb_build_object('para', v_aus)));
  END IF;
  RETURN jsonb_build_object('status', 'ok', 'confirmados', v_conf, 'novos', v_novos, 'relidos', v_relidos);
END
$function$;

CREATE OR REPLACE FUNCTION public.salvar_plan_tecido_cards(_colecao_id uuid, _arvore jsonb, _rev_base integer, _cards jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_res jsonb;
  v_plan uuid;
  v_antes uuid[];
  v_foto uuid;
  v_tenant uuid;
  v_nome text;
  v_dados jsonb;
begin
  if not public.tenant_module_enabled('criacao') then
    raise exception 'Módulo criacao não habilitado para esta loja' using errcode='42501';
  end if;
  PERFORM public._exige_modulos('otb');  -- [modularidade P-253 A] Plan. Tecido faz parte do OTB
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_plan_tecido.
  PERFORM public._seg_exige_pagina('criacao_plan_tecido');
  -- [auditoria global] o Salvar do Plan. Tecido apaga e regrava a arvore inteira: vira UM registro (cards enviados/pulados, avisos e o numero da foto de seguranca do estado de ANTES).
  -- A foto e a que o core tirou NESTE Salvar (so existe quando o plano ja tinha subcolecoes): a que nao estava na lista de antes. O core valida a loja; aqui so se le.
  SELECT c.tenant_id, c.nome INTO v_tenant, v_nome FROM public.colecoes c WHERE c.id = _colecao_id;
  SELECT pt.id INTO v_plan FROM public.plan_tecido pt WHERE pt.colecao_id = _colecao_id;
  v_antes := ARRAY(SELECT s.id FROM public.plan_tecido_snapshots s WHERE s.plan_id = v_plan);
  v_res := public._salvar_plan_tecido_cards_core(_colecao_id, _arvore, _rev_base, _cards);
  SELECT pt.id INTO v_plan FROM public.plan_tecido pt WHERE pt.colecao_id = _colecao_id;
  IF v_plan IS NOT NULL AND v_tenant IS NOT NULL THEN
    SELECT s.id INTO v_foto FROM public.plan_tecido_snapshots s
     WHERE s.plan_id = v_plan AND NOT (s.id = ANY (v_antes)) ORDER BY s.created_at DESC, s.id LIMIT 1;
    v_dados := jsonb_build_object(
      'Cards enviados', jsonb_build_object('para', CASE WHEN jsonb_typeof(_cards) = 'array' THEN jsonb_array_length(_cards) ELSE 0 END),
      'Cards pulados', jsonb_build_object('para', CASE WHEN jsonb_typeof(v_res -> 'pulados') = 'array' THEN jsonb_array_length(v_res -> 'pulados') ELSE 0 END),
      'Avisos', jsonb_build_object('para', CASE WHEN jsonb_typeof(v_res -> 'avisos') = 'array' THEN jsonb_array_length(v_res -> 'avisos') ELSE 0 END));
    IF v_foto IS NOT NULL THEN
      v_dados := v_dados || jsonb_build_object('Foto de segurança', jsonb_build_object('para', v_foto));
    END IF;
    PERFORM public._audit_acao('salvou', 'Plan. Tecido', 'plan_tecido', v_plan, v_tenant, 'Salvou o Plan. Tecido "' || coalesce(v_nome, '') || '"', v_dados);
  END IF;
  RETURN v_res;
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
  -- [auditoria global] o MESMO registro de antes (acao 'excluir', entidade Loja, tabela tenants, sem loja), agora gravado por _audit_acao: ganha verbo `excluiu`, origem e autor pelo cabecalho.
  -- CRITICO: se o registro falhar, a exclusao da loja inteira e RECUSADA (auditoria_obrigatoria), como o INSERT direto de antes (que tambem derrubava a funcao).
  PERFORM public._audit_acao('excluiu', 'Loja', 'tenants', _tenant_id, NULL,
    'Excluiu Loja "' || coalesce((SELECT t.nome FROM public.tenants t WHERE t.id = _tenant_id), '') || '"', NULL, true);
  PERFORM public._wipe_tenant_core(_tenant_id, true);
  DELETE FROM public.tenants WHERE id = _tenant_id;
END;
$function$;

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.set_user_permissions(uuid,uuid,jsonb)', '70169b8a893e7bf19ab0c4a6f19d6127', 'set_user_permissions', true),
      ('public.salvar_papel(uuid,uuid,text,text,jsonb)', '4bb5049a62c38f58b1ab47b325270049', 'salvar_papel', true),
      ('public.aprovar_servico_mo(uuid,uuid,boolean,text)', 'a24f7bc06f94b9f5fbfa63ff9e33a822', 'aprovar_servico_mo', true),
      ('public.reprocessar_faltas_corte(uuid)', '9040485ba243b3216c945366a193460c', 'reprocessar_faltas_corte', true),
      ('public.integracao_gerar_json_confirmar(uuid,jsonb)', 'f2c7b948efd447c7a9ce8849327f5266', 'integracao_gerar_json_confirmar', true),
      ('public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)', '9e71aba7c5cb8a06adc6614799c43144', 'salvar_plan_tecido_cards', true),
      ('public.excluir_loja(uuid)', 'b67e0568e8d5de6572ff0c38ec20796f', 'excluir_loja', true),
      ('public._audit_perms_snap(text,uuid)', 'd0d6a1776f74b84002fb3cfd10dc0f0b', '_audit_perms_snap', false),
      ('public._audit_perms_dif(jsonb,jsonb)', '0f087083b54bb3879ee4ac0419125c72', '_audit_perms_dif', false)
    ) AS x(sig, depois, nome, rpc) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) <> r.depois THEN
      RAISE EXCEPTION 'audg640_pos: % ficou com md5 diferente do esperado', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = r.nome) <> 1 THEN
      RAISE EXCEPTION 'audg640_pos: % tem mais de 1 assinatura', r.nome USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0)
       OR has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE')
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE')
       OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE') IS DISTINCT FROM r.rpc THEN
      RAISE EXCEPTION 'audg640_pos: % com EXECUTE diferente do esperado (RPC: authenticated + service_role; auxiliar: so service_role)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
