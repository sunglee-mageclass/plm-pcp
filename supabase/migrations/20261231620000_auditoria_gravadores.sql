-- Auditoria global (Deploy B, Task 2, parte 2 de 3): os 2 GRAVADORES passam a usar a base da 610000. Troca EXATA de texto (so estas 2 funcoes; nenhum gatilho e tocado, nenhuma tabela):
--   fn_audit()  (gatilho AFTER em 33 tabelas, DEFINER) - o que muda:
--     * app.audit_silencio = '<tabela>[,<tabela>]' cala SO a tabela nomeada (D7; a funcao de secao liga e restaura);
--     * o AUTOR vem de _audit_autor() (login; depois o cabecalho da chave de servico; depois "Sistema (motivo)") - antes era so auth.uid() (D1). Quando a origem e `sistema` (sem login, sem
--       cabecalho) user_id e user_nome ficam NULOS, como sempre foram: o nome "Sistema (motivo)" so existe dentro do _audit_autor (a coluna origem diz quem gravou), e o historico do
--       produto e os 3 extratos de estoque - que leem user_nome - continuam IGUAIS ao de antes (RF-6; o nome do recebedor vem do proprio registro da OC);
--     * grava as 6 colunas novas: verbo (_audit_verbo, a regra unica), modelo_id (o proprio card; ou modelo_id da linha; ou via cad_id), rotulo (REF ou nome do card; nas outras tabelas o rotulo de sempre),
--       origem, motivo, salvar_id; id, tenant_id, modelo_id e cad_id lidos do texto sao CONVERTIDOS so se forem uuid validos (senao ficam NULOS e a gravacao segue - nunca um erro de conversao);
--     * o registro de EXCLUSAO guarda a FICHA {campo:{de:valor,para:null}} em dados (D8; antes dados era nulo); texto longo guarda os 2000 primeiros caracteres (M7);
--     * nomes legiveis de entidade: as 27 entidades de hoje mantem o texto byte a byte; as tabelas que a Task 3 vai ligar ganham nome (um nome por tabela, antes do ELSE do nome tecnico);
--     * o bloco EXCEPTION (D5): acao CRITICA (_audit_critica: baixa de estoque, usuarios/papeis/permissoes, pagar/desfazer parcela, fechar/reabrir custo/preco/lacrado) que nao consegue registrar RECUSA a
--       gravacao inteira (P0001 auditoria_obrigatoria: <tabela>); com a chave _audit_exige_ator LIGADA, tambem a critica pela chave de servico sem cabecalho (auditoria_sem_autor); as demais seguem e a
--       falha vai para audit_falhas. Um erro ao gravar a falha nunca derruba o negocio.
--       A criticidade e decidida ANTES de chamar _audit_autor/_audit_verbo/_audit_critica, so com copias jsonb da linha (to_jsonb(OLD) x to_jsonb(NEW), campo a campo): se uma dessas funcoes falhar,
--       a decisao ja esta tomada. Regras: parcelas e parcelas_servico = `status` mudou e um dos lados e `pago` (e DELETE de parcela paga); modelos = qualquer mudanca em custo_fechado_em,
--       preco_varejo_fechado_em, preco_atacado_fechado_em ou lacrado (inclui re-carimbar a data de fechamento). O carimbo repetido e critico mas NAO ganha verbo novo.
--       Antes de levantar `auditoria_obrigatoria` a funcao escreve um RAISE LOG com tabela, SQLSTATE e mensagem da causa (para o log do servidor; a mensagem do erro continua so com a tabela).
--     * As linhas de INSERT/UPDATE guardam acao, entidade, tabela, registro_id, descricao, dados e tenant_id IGUAIS as de antes (historico_modelo e os 3 extratos de estoque nao mudam: RF-6).
--       Muda so o que e novo: as 6 colunas novas (e o nome de entidade das tabelas novas).
--   _audit_evento_secao(uuid,uuid,text,text,jsonb)  (registro de SECAO, DEFINER; mesma assinatura): autor por _audit_autor (user_nome NULO na origem `sistema`), verbo `salvou`, modelo_id/rotulo do card
--     (se existir), origem/motivo/salvar_id; a falha vai para audit_falhas (operacao 'SECAO') e a funcao devolve - nunca derruba o salvamento (as 14 funcoes que a chamam ja a tratam assim).
-- LIMITE CONHECIDO (M4, sem efeito no negocio): linha FILHA apagada em CASCATA junto com o pai (ex.: producao_oficina quando o cad e excluido) e registrada SEM modelo_id, porque o cad que daria
--   o modelo ja nao existe quando o gatilho roda; a lupa do produto nao a encontra (o registro em si - quem, quando, o que - fica).
-- ACCEPTED-MD5 (md5 do pg_get_functiondef):
--   public.fn_audit()  ANTES 63e5855f24d17914aef609e35ffc499b  DEPOIS 2b907aa7457ce5b39c94fa80b5f56ce1
--   public._audit_evento_secao(uuid,uuid,text,text,jsonb)  ANTES b102e335029fcd1e14bdb6369ffef74a  DEPOIS 84e7fd337f910eee2ecf7b8e2f08e484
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
      ('public._audit_ficha(jsonb)', ARRAY['a2bc6cbad1383eb435c851c30f16f009']::text[]),
      ('public._audit_exige_ator()', ARRAY['595d6063a789208ad8bfb6e41a42d5ae', 'fafd37b7ffdfbeccd2c04fb39a207c9a']::text[]),
      ('public._audit_autor()', ARRAY['9818d76a40e0b4fbc2225d322b5ab44b']::text[]),
      ('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)', ARRAY['216e0868db2e6f8e7b4b9888ebea3807']::text[])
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
  IF v NOT IN ('63e5855f24d17914aef609e35ffc499b', '2b907aa7457ce5b39c94fa80b5f56ce1') THEN
    RAISE EXCEPTION 'audg620_texto: public.fn_audit com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._audit_evento_secao(uuid,uuid,text,text,jsonb)')));
  IF v NOT IN ('b102e335029fcd1e14bdb6369ffef74a', '84e7fd337f910eee2ecf7b8e2f08e484') THEN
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
  v_vb text; v_crit boolean := false; v_aut record; v_modelo uuid; v_rot text; v_msg text; v_sqlstate text; v_t text;
BEGIN
  -- D7: dentro de uma funcao de secao que ja grava o proprio registro, app.audit_silencio = '<tabela>[,<tabela>]' cala SO a tabela nomeada.
  IF TG_TABLE_NAME = ANY (string_to_array(replace(coalesce(current_setting('app.audit_silencio', true), ''), ' ', ''), ',')) THEN
    RETURN NULL;
  END IF;

  IF (TG_OP = 'INSERT') THEN v_acao := 'criar'; v_verbo := 'Criou'; v_row := to_jsonb(NEW);
  ELSIF (TG_OP = 'UPDATE') THEN v_acao := 'editar'; v_verbo := 'Editou'; v_row := to_jsonb(NEW);
  ELSE v_acao := 'excluir'; v_verbo := 'Excluiu'; v_row := to_jsonb(OLD);
  END IF;

  -- D5: a decisao de CRITICA nasce aqui, so das copias em jsonb (v_old/v_new/v_row): nada de funcao auxiliar nem de OLD/NEW campo a campo (tabela sem o campo daria erro
  -- dentro do proprio tratamento). Assim um erro adiante (autor, verbo, ficha, INSERT) nunca a perde. A lista de tabelas e a MESMA de _audit_critica (o teste de deriva compara).
  -- Parcela: o status mudou e um dos lados e `pago` (pagar, desfazer) ou foi excluida PAGA. Card: mudou (qualquer mudanca, inclusive recarimbo) custo/preco varejo/preco atacado fechado ou lacrado.
  IF (TG_OP = 'UPDATE') THEN
    v_old := to_jsonb(OLD); v_new := v_row;
  END IF;
  v_crit := TG_TABLE_NAME IN ('estoque_tecido_baixas', 'users', 'user_roles', 'user_permissions', 'papeis', 'papel_permissoes')
    OR (TG_TABLE_NAME IN ('parcelas', 'parcelas_servico') AND (
          (TG_OP = 'UPDATE' AND (v_old -> 'status') IS DISTINCT FROM (v_new -> 'status') AND 'pago' IN (coalesce(v_old ->> 'status', ''), coalesce(v_new ->> 'status', '')))
          OR (TG_OP = 'DELETE' AND v_row ->> 'status' = 'pago')))
    OR (TG_TABLE_NAME = 'modelos' AND TG_OP = 'UPDATE' AND (
          (v_old -> 'custo_fechado_em') IS DISTINCT FROM (v_new -> 'custo_fechado_em')
          OR (v_old -> 'preco_varejo_fechado_em') IS DISTINCT FROM (v_new -> 'preco_varejo_fechado_em')
          OR (v_old -> 'preco_atacado_fechado_em') IS DISTINCT FROM (v_new -> 'preco_atacado_fechado_em')
          OR (v_old -> 'lacrado') IS DISTINCT FROM (v_new -> 'lacrado')));

  -- tenant: a propria loja (tenants) ou a coluna tenant_id; null em tabelas globais. Valor que nao e uuid vira NULO (nunca erro: a linha de auditoria grava mesmo assim).
  IF (TG_TABLE_NAME = 'user_roles') THEN
    -- user_roles nao tem tenant_id: resolve pela loja do usuario.
    v_t := v_row->>'user_id';
    IF pg_input_is_valid(v_t, 'uuid') THEN
      SELECT tenant_id INTO v_tenant FROM public.users WHERE id = v_t::uuid;
    END IF;
  ELSE
    v_t := CASE WHEN TG_TABLE_NAME = 'tenants' THEN v_row->>'id' ELSE v_row->>'tenant_id' END;
    IF pg_input_is_valid(v_t, 'uuid') THEN
      v_tenant := v_t::uuid;
    END IF;
  END IF;
  v_t := v_row->>'id';
  IF pg_input_is_valid(v_t, 'uuid') THEN
    v_rid := v_t::uuid;
  END IF;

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
    WHEN 'colecoes' THEN 'Coleção'
    WHEN 'ocs_etiqueta' THEN 'OC de Insumo'
    WHEN 'ocs_p_acabado' THEN 'OC de Produto Acabado'
    WHEN 'ocs_importado' THEN 'OC de Importado'
    WHEN 'ocs_tecido_itens' THEN 'Item da OC de Tecido'
    WHEN 'ocs_aviamento_itens' THEN 'Item da OC de Aviamento'
    WHEN 'ocs_etiqueta_itens' THEN 'Item da OC de Insumo'
    WHEN 'ocs_p_acabado_itens' THEN 'Item da OC de Produto Acabado'
    WHEN 'ocs_importado_itens' THEN 'Item da OC de Importado'
    WHEN 'produtos_acabados' THEN 'Produto Acabado'
    WHEN 'produtos_importados' THEN 'Produto Importado'
    WHEN 'papeis' THEN 'Papel'
    WHEN 'papel_permissoes' THEN 'Permissões do Papel'
    WHEN 'variantes_tecido' THEN 'Cor do Tecido'
    WHEN 'variantes_aviamento' THEN 'Cor do Aviamento'
    WHEN 'variantes_etiqueta' THEN 'Cor do Insumo'
    WHEN 'modelo_servico_mo' THEN 'Mão de Obra (Serviço)'
    WHEN 'cores' THEN 'Cor'
    WHEN 'cores_apelido' THEN 'Apelido de Cor'
    WHEN 'categorias_tecido' THEN 'Categoria de Tecido'
    WHEN 'categorias_aviamento' THEN 'Categoria de Aviamento'
    WHEN 'categorias_produto' THEN 'Categoria de Produto'
    WHEN 'categorias_fornecedor' THEN 'Categoria de Fornecedor'
    WHEN 'categorias_terceirizado' THEN 'Categoria de Serviço'
    WHEN 'subcategorias_tecido' THEN 'Subcategoria de Tecido'
    WHEN 'subcategorias_aviamento' THEN 'Subcategoria de Aviamento'
    WHEN 'subcategorias1_produto' THEN 'Subcategoria 1 de Produto'
    WHEN 'subcategorias2_produto' THEN 'Subcategoria 2 de Produto'
    WHEN 'tipos_colaborador' THEN 'Tipo de Colaborador'
    WHEN 'tipos_insumo' THEN 'Tipo de Insumo'
    WHEN 'grupos_produto' THEN 'Grupo de Produto'
    WHEN 'linhas' THEN 'Linha'
    WHEN 'materiais_aviamento' THEN 'Material de Aviamento'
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

  -- D5: o verbo e a criticidade sao calculados ANTES do autor (e depois da decisao por jsonb la em cima, que so pode ser reforcada, nunca perdida).
  v_vb := public._audit_verbo(TG_TABLE_NAME, v_acao, v_dados);
  v_crit := v_crit OR public._audit_critica(TG_TABLE_NAME, v_vb);

  -- D1: quem fez (login; depois o cabecalho da chave de servico; depois "Sistema (motivo)"). user_nome fica NULO quando a origem e o sistema, como nas linhas de
  -- antes (o extrato de estoque e o historico do produto contam com o nulo); quem escreve "Sistema (motivo)" e a leitura, por origem + motivo.
  SELECT * INTO v_aut FROM public._audit_autor();
  v_user := v_aut.user_id;
  v_nome := CASE WHEN v_aut.origem = 'sistema' THEN NULL ELSE v_aut.nome END;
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
      v_t := v_row->>'modelo_id';
      IF pg_input_is_valid(v_t, 'uuid') THEN
        v_modelo := v_t::uuid;
      END IF;
    ELSIF v_row ? 'cad_id' THEN
      v_t := v_row->>'cad_id';
      IF pg_input_is_valid(v_t, 'uuid') THEN
        SELECT c.modelo_id INTO v_modelo FROM public.cad c WHERE c.id = v_t::uuid;
      END IF;
    END IF;
  END IF;

  INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, verbo, modelo_id, rotulo, origem, motivo, salvar_id)
  VALUES (v_tenant, v_user, v_nome, v_acao, v_entidade, TG_TABLE_NAME, v_rid, v_desc, v_dados, v_vb, v_modelo, v_rot, v_aut.origem, v_aut.motivo, v_aut.salvar_id);

  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  -- D5: acao CRITICA (decidida acima, por jsonb, e reforcada pelo verbo) nunca fica sem registro: a gravacao do negocio inteira volta. Sem autor (chave ligada) tambem.
  IF v_msg LIKE 'auditoria_sem_autor:%' THEN
    RAISE;
  END IF;
  IF v_crit THEN
    -- a CAUSA vai para o log do servidor (sobrevive ao rollback e nao chega ao navegador); o erro de quem gravou segue so com a tabela
    RAISE LOG 'auditoria_obrigatoria: tabela=% sqlstate=% mensagem=%', TG_TABLE_NAME, v_sqlstate, left(v_msg, 500);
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
  VALUES (_tenant, v_uid, CASE WHEN v_aut.origem = 'sistema' THEN NULL ELSE v_aut.nome END, 'editar', _entidade, _tabela, _modelo_id, 'Editou ' || _entidade, _diff, public._audit_verbo(_tabela, 'salvar', _diff), v_modelo, v_rot, v_aut.origem, v_aut.motivo, v_aut.salvar_id);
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
      ('public.fn_audit()', '2b907aa7457ce5b39c94fa80b5f56ce1', 'fn_audit'),
      ('public._audit_evento_secao(uuid,uuid,text,text,jsonb)', '84e7fd337f910eee2ecf7b8e2f08e484', '_audit_evento_secao')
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
