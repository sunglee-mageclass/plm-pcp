-- DEPLOY DA PERMISSÃO PRÓPRIA DO MURAL (69º) — PASSO 0 (SÓ LEITURA, ESTRITO)
-- Sempre executado em transação READ ONLY por passo0.sh (jsonb_object_agg inline; NUNCA CREATE FUNCTION; nada é gravado).
-- Confere, antes e depois da ida (a mesma consulta serve para os dois lados):
--   (1) o DEPLOY ANTERIOR INTEIRO (68º = Deploy do Mural): as 22 funções do Mural que a 992000 NÃO troca (os 15 `_core`, os 3 auxiliares,
--       os 3 gatilhos e `mural_vagas_plano`), no md5 que o 68º deixou; os objetos das migrations 940000..990000 (tabelas, gatilhos, policies por NOME,
--       publicação do Realtime, colunas, índice, CHECK); `_auditoria_area` 4d0254b7… e `_auditoria_numjson_ok` af1eb242… (950000 e 991000); a chave 690000
--       LIGADA. ⚠️ Os 14 wrappers e as 6 policies de leitura NÃO entram aqui: são o que a ida troca, e quem os confere é a parte (3). Por isso a parte (1)
--       dá OK tanto ANTES quanto DEPOIS da ida (a ida e o portão rodam o Passo 0 estrito de novo, depois de aplicar);
--   (2) as DEPENDÊNCIAS que a 992000 exige no guarda: `user_can_view(text)`, `_seg_exige_pagina(text[])`, `_exige_modulos(text[])`, as 6 tabelas `mural_*`;
--   (3) o ESTADO da 992000 (ANTES | DEPOIS | INESPERADO) pelo md5 dos 14 wrappers e pelo `qual` das 6 policies `<tabela>_sel`. Situação: PRE-IDA (tudo ANTES),
--       POS-IDA (tudo DEPOIS) ou INESPERADO (qualquer outro texto, policy a mais ou de outro formato, RLS desligada, ou MISTO: um pouco de cada = INESPERADO);
--   (3b) os DONOS, pelo MESMO predicado da guarda da ida (`$guarda$` da 992000; Passo 0 e ida concordam, o Passo 0 nunca passa onde a ida recusaria): as 6 tabelas têm o
--       MESMO dono, nenhuma tem FORCE ROW LEVEL SECURITY, e TODA função DEFINER de `public` cujo CORPO cita as 6 tabelas (qualquer nome, não só `mural*`), mais a função de cada um
--       dos 5 gatilhos do pedido (em qualquer schema), tem esse dono (a função DEFINER lê a tabela como dono; sem FORCE ela passa por cima da policy nova; com outro dono, ou com
--       FORCE, passaria a ser barrada pela policy da 992000) → senão PARE. Função do Mural sem DEFINER a ida aceita: a conferência de donos NÃO para por isso (só a lista como INFORMATIVO);
--       as outras conferências ainda param (função `mural*` desconhecida = `mural_extras` → INESPERADO; função conhecida que deixou de ser DEFINER muda o md5 → `base68`/wrappers);
--   (4) INFORMATIVO para o dono (nunca PARE): quem tem a chave antiga de aprovar troca e deixa de ter; quantas pessoas já têm o Mural novo (esperado 0 na ida);
--       pedidos de troca pendentes e de quem; quantas pessoas editam o Planejamento hoje (perdem o Mural até receberem o acesso); consultas ativas/longas.
-- Cada md5 daqui vem da migration (ACCEPTED-MD5) ou do `passo0.sql` do 68º (`repin.sh` confere nos dois sentidos).
BEGIN TRANSACTION READ ONLY;

DO $$
DECLARE
  r record;
  v_m jsonb := '{}'::jsonb;

  -- (1) deploy anterior
  v_690_val boolean := false;
  v_ant_falhas text[] := ARRAY[]::text[];
  v_aud_area text;
  v_aud_num text;
  v_o940 int; v_o950 int; v_o960 int; v_o970 int; v_o990 int;

  -- (2) dependências
  v_dep_faltam text[] := ARRAY[]::text[];

  -- (3) estado da 992000
  v_f_antes int := 0; v_f_depois int := 0; v_f_outro text[] := ARRAY[]::text[];
  v_p_antes int := 0; v_p_depois int := 0; v_p_outro text[] := ARRAY[]::text[];
  v_n int;
  v_q text;
  v_ok boolean;
  v_rls boolean;
  v_force boolean;
  v_est text := 'INESPERADO';
  v_ordem text := 'OK';
  v_sit text := 'INESPERADO';
  v_tab_extras text[];
  v_fn_extras text[];
  v_mural_tabelas int;
  v_mural_pub int;

  -- (3b) donos
  v_donos_falhas text[] := ARRAY[]::text[];
  v_dono_tab text[];
  v_dono_oid oid;
  v_dono_fn text[];
  v_fn_dono_outro text[];
  v_force_tabs text[];
  v_nodef_fns text[];

  -- (4) informativos
  v_lojas bigint; v_modelos bigint; v_colecoes bigint; v_subcol bigint; v_audit_total bigint; v_mural_linhas bigint := 0; v_n_tab bigint;
  v_pessoas bigint := 0; v_edit_plan bigint := 0; v_ve_plan bigint := 0;
  v_ant_users bigint := 0; v_ant_papeis bigint := 0; v_ant_pessoas bigint := 0;
  v_novo_users bigint := 0; v_novo_papeis bigint := 0;
  v_ped bigint := 0; v_ped_pend bigint := 0; v_ped_quem text := '';
  v_cons_ativas bigint; v_tx_longas bigint; v_con_abertas bigint; v_a15 bigint; v_a1h bigint;
BEGIN
  SELECT coalesce(jsonb_object_agg(sig, md5(pg_get_functiondef(to_regprocedure(sig)))), '{}'::jsonb)
    INTO v_m
    FROM unnest(ARRAY[
      'public._audit_exige_ator()',
      'public._auditoria_area(text)',
      'public._auditoria_numjson_ok(text,text)',
      -- as 22 funções do Mural que a 992000 NÃO troca
      'public._mural_data_lancamento(uuid,uuid,text)',
      'public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)',
      'public._mural_excluir_vaga_core(uuid)',
      'public._mural_vagas_plano_core(uuid,uuid)',
      'public.mural_vagas_plano(uuid,uuid)',
      'public._mural_vaga_virar_card_core(uuid,uuid)',
      'public._mural_vaga_concluir_core(uuid,uuid)',
      'public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)',
      'public._mural_excluir_adesivo_core(uuid,uuid)',
      'public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)',
      'public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)',
      'public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)',
      'public._mural_referencias_arranjo_unico()',
      'public._mural_aparencia_unica()',
      'public.fn_mural_pedido_unico()',
      'public.fn_mural_pedido_velho()',
      'public._mural_cancelar_troca_core(uuid)',
      'public.fn_mural_pedido_confirma_anterior()',
      'public._mural_confirmar_resultado_troca_core(uuid)',
      'public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)',
      'public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)',
      'public._mural_decidir_troca_core(uuid,boolean,text)',
      -- os 14 wrappers que a 992000 troca (parte 3)
      'public.mural_cancelar_troca(uuid)',
      'public.mural_confirmar_resultado_troca(uuid)',
      'public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)',
      'public.mural_decidir_troca(uuid,boolean,text)',
      'public.mural_excluir_adesivo(uuid)',
      'public.mural_excluir_vaga(uuid)',
      'public.mural_limpar_aparencia(uuid,uuid,text,integer)',
      'public.mural_pedir_troca(uuid,uuid,uuid,text,text)',
      'public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)',
      'public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)',
      'public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)',
      'public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)',
      'public.mural_vaga_concluir(uuid,uuid)',
      'public.mural_vaga_virar_card(uuid,uuid)'
    ]) AS sig
   WHERE to_regprocedure(sig) IS NOT NULL;

  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  -- (1) DEPLOY ANTERIOR INTEIRO (68º = Deploy do Mural), SEM os 14 wrappers e SEM as 6 policies de leitura
  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  IF v_m->>'public._audit_exige_ator()' = 'fafd37b7ffdfbeccd2c04fb39a207c9a' THEN
    EXECUTE 'SELECT public._audit_exige_ator()' INTO v_690_val;
  END IF;
  IF NOT coalesce(v_690_val, false) THEN v_ant_falhas := v_ant_falhas || '65-690000-DESLIGADA_ou_ausente'::text; END IF;

  v_aud_area := v_m->>'public._auditoria_area(text)';
  v_aud_num := v_m->>'public._auditoria_numjson_ok(text,text)';
  IF v_aud_area IS DISTINCT FROM '4d0254b7752424a01a8c9d5292fc5e11' THEN v_ant_falhas := v_ant_falhas || ('68-950000-_auditoria_area(vivo=' || coalesce(v_aud_area, 'ausente') || ')'); END IF;
  IF v_aud_num IS DISTINCT FROM 'af1eb24268cb6096a3fa01631495b4fc' THEN v_ant_falhas := v_ant_falhas || ('68-991000-_auditoria_numjson_ok(vivo=' || coalesce(v_aud_num, 'ausente') || ')'); END IF;

  FOR r IN SELECT * FROM (VALUES
      ('940000', 'public._mural_data_lancamento(uuid,uuid,text)', 'fe1fe681acb4239b4c7ebf4f5f4b2e1f'),
      ('940000', 'public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)', '2812860bdd803b16b487c9e3c3d642e2'),
      ('940000', 'public._mural_excluir_vaga_core(uuid)', '82e568da8ccb0654daa217609c70a5df'),
      ('940000', 'public._mural_vagas_plano_core(uuid,uuid)', '1f577a91d6ceadb65dfa12c4a3ba5a76'),
      ('940000', 'public.mural_vagas_plano(uuid,uuid)', 'a4d0f6175038f8cd0f4b64d03c23be3e'),
      ('940000', 'public._mural_vaga_virar_card_core(uuid,uuid)', '84a1709f6e19542637566225066c6059'),
      ('940000', 'public._mural_vaga_concluir_core(uuid,uuid)', 'bcd4294a5989f3442d88cffe42a01d47'),
      ('950000', 'public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)', '00a474c41523c52331890905486885de'),
      ('950000', 'public._mural_excluir_adesivo_core(uuid,uuid)', 'f5127e62488ffd21366a4fb0ce9695b7'),
      ('950000', 'public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)', '21929e3c83eada011d120fb9d3861282'),
      ('950000', 'public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)', '862054aac9a784b6e03b04ce8d83b591'),
      ('950000', 'public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)', '3eea4b00fe545cbd425e035e7eee4695'),
      ('950000', 'public._mural_referencias_arranjo_unico()', '483d4c40b682fc0bfcc7583ced18ce64'),
      ('950000', 'public._mural_aparencia_unica()', 'd3029e9671fc16437018c697b875a814'),
      ('960000', 'public.fn_mural_pedido_unico()', '25caf04d93ea13ff71b749f460e1826f'),
      ('960000', 'public.fn_mural_pedido_velho()', 'b3cdbc706f80779509424c1b308bfeeb'),
      ('960000', 'public._mural_cancelar_troca_core(uuid)', '73b0d2e097ec4db6a1ad5d94b0dac06b'),
      ('970000', 'public.fn_mural_pedido_confirma_anterior()', '0ab86a0d16b9b1d22428817e06d77de3'),
      ('970000', 'public._mural_confirmar_resultado_troca_core(uuid)', 'b469e26f1a58678fc297c64f2a932dc7'),
      ('990000', 'public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)', 'c0515e8658e9010fff9ba1fcebc35a9e'),
      ('980000', 'public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', 'dceb4b688c215be3dd8c57fd16829c1e'),
      ('980000', 'public._mural_decidir_troca_core(uuid,boolean,text)', '9fc6521f5244df0063448e17bd9483da')
    ) AS f(mig, sig, esperado)
  LOOP
    IF (v_m->>r.sig) IS DISTINCT FROM r.esperado THEN
      v_ant_falhas := v_ant_falhas || ('68-' || r.mig || '-' || split_part(replace(r.sig, 'public.', ''), '(', 1) || '(vivo=' || coalesce(v_m->>r.sig, 'ausente') || ')');
    END IF;
  END LOOP;

  -- objetos de cada migration do Mural (tabelas, gatilhos, policies POR NOME, publicação, colunas, índice, CHECK); a 992000 troca só o TEXTO das 6 policies, nunca o nome
  SELECT count(*) INTO v_o940 FROM (
    SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname = 'mural_vagas'
    UNION ALL SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname = 'mural_vagas' AND t.tgname = 'audit_mural_vagas'
    UNION ALL SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_vagas' AND policyname = 'mural_vagas_sel'
    UNION ALL SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_vagas'
  ) o;
  SELECT count(*) INTO v_o950 FROM (
    SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia')
    UNION ALL SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace
        AND (c.relname, t.tgname) IN (('mural_adesivos', 'audit_mural_adesivos'), ('mural_referencias', 'audit_mural_referencias'), ('mural_referencias_arranjo', 'audit_mural_referencias_arranjo'),
                                      ('mural_aparencia', 'audit_mural_aparencia'), ('mural_referencias_arranjo', 'trg_mural_referencias_arranjo_unico'), ('mural_aparencia', 'trg_mural_aparencia_unica'))
    UNION ALL SELECT 1 FROM pg_policies WHERE schemaname = 'public'
        AND (tablename, policyname) IN (('mural_adesivos', 'mural_adesivos_sel'), ('mural_referencias', 'mural_referencias_sel'), ('mural_referencias_arranjo', 'mural_referencias_arranjo_sel'), ('mural_aparencia', 'mural_aparencia_sel'))
    UNION ALL SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename IN ('mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia')
  ) o;
  SELECT count(*) INTO v_o960 FROM (
    SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname = 'mural_pedidos_troca'
    UNION ALL SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace
        AND (c.relname, t.tgname) IN (('mural_pedidos_troca', 'trg_mural_pedido_unico'), ('modelos', 'trg_mural_pedido_velho'))
    UNION ALL SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_pedidos_troca' AND policyname = 'mural_pedidos_troca_sel'
    UNION ALL SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_pedidos_troca'
  ) o;
  SELECT count(*) INTO v_o970 FROM (
    SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mural_pedidos_troca' AND column_name IN ('visto_em', 'visto_por', 'visto_por_nome')
    UNION ALL SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'mural_pedidos_troca' AND indexname = 'mural_pedidos_troca_nao_visto_idx'
    UNION ALL SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname = 'mural_pedidos_troca' AND t.tgname = 'trg_mural_pedido_confirma_anterior'
  ) o;
  SELECT count(*) INTO v_o990 FROM (
    SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mural_adesivos' AND column_name IN ('largura', 'altura')
    UNION ALL SELECT 1 FROM pg_constraint k WHERE k.conrelid = to_regclass('public.mural_adesivos') AND k.conname = 'mural_adesivos_tamanho_valido'
  ) o;
  IF v_o940 <> 4 THEN v_ant_falhas := v_ant_falhas || ('68-940000-objetos=' || v_o940 || '/4'); END IF;
  IF v_o950 <> 18 THEN v_ant_falhas := v_ant_falhas || ('68-950000-objetos=' || v_o950 || '/18'); END IF;
  IF v_o960 <> 5 THEN v_ant_falhas := v_ant_falhas || ('68-960000-objetos=' || v_o960 || '/5'); END IF;
  IF v_o970 <> 5 THEN v_ant_falhas := v_ant_falhas || ('68-970000-objetos=' || v_o970 || '/5'); END IF;
  IF v_o990 <> 3 THEN v_ant_falhas := v_ant_falhas || ('68-990000-objetos=' || v_o990 || '/3'); END IF;

  RAISE INFO 'RESULTADO base68 %', CASE WHEN cardinality(v_ant_falhas) = 0 THEN 'OK' ELSE 'PARE' END;
  RAISE INFO 'RESULTADO base68_falhas %', coalesce(nullif(array_to_string(v_ant_falhas, ';'), ''), 'nenhuma');

  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  -- (2) DEPENDÊNCIAS da 992000 (o que o guarda dela exige; se faltar, a migration recusa — aqui é antes)
  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  FOR r IN SELECT unnest(ARRAY['mural_vagas', 'mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia', 'mural_pedidos_troca',
                               'users', 'user_permissions', 'papel_permissoes', 'user_roles', 'modelos', 'audit_log']) AS t
  LOOP
    IF to_regclass('public.' || r.t) IS NULL THEN v_dep_faltam := v_dep_faltam || ('tabela:' || r.t); END IF;
  END LOOP;
  FOR r IN SELECT unnest(ARRAY['public.user_can_view(text)', 'public._seg_exige_pagina(text[])', 'public._exige_modulos(text[])',
                               'public.get_user_tenant_id()', 'public._perm_efetiva(uuid)']) AS s
  LOOP
    IF to_regprocedure(r.s) IS NULL THEN v_dep_faltam := v_dep_faltam || ('funcao:' || r.s); END IF;
  END LOOP;
  RAISE INFO 'RESULTADO dep %', CASE WHEN cardinality(v_dep_faltam) = 0 THEN 'OK' ELSE 'PARE' END;
  RAISE INFO 'RESULTADO dep_faltam %', coalesce(nullif(array_to_string(v_dep_faltam, ';'), ''), 'nenhuma');

  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  -- (3) ESTADO da 992000: 14 wrappers (md5) + 6 policies (qual, por IGUALDADE exata) + RLS ligada
  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  FOR r IN SELECT * FROM (VALUES
      ('public.mural_cancelar_troca(uuid)', '80013ed28517bd5f400d91015fb511b1', '4b089f1abe281370d71924d6be4b9657'),
      ('public.mural_confirmar_resultado_troca(uuid)', 'd76509100864bdc5fa2acc47796b16e5', '2012e8c370fa877658f11f53d68cea47'),
      ('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)', 'bad18a32841436271b63f4ec08edf1d4', 'd5599311aae4edff2d619808a59db4c9'),
      ('public.mural_decidir_troca(uuid,boolean,text)', 'b5e5bb4f387fd40ea547ccad030fa18e', '41ea104766648d92a5058c9809d07221'),
      ('public.mural_excluir_adesivo(uuid)', '7ba41d4f41567e96011ebb6996d48694', '56612b4875043b3fb27568a835e82562'),
      ('public.mural_excluir_vaga(uuid)', 'd97c066596cd5f6e0cc3801e98bb0e03', '9c316b8bb24143f44911cb68f4b3f21d'),
      ('public.mural_limpar_aparencia(uuid,uuid,text,integer)', '716952aec4925e7b7cacc7ec1a90c6c0', '33edeaf324ab125847a9fc92b4aced28'),
      ('public.mural_pedir_troca(uuid,uuid,uuid,text,text)', '4d95079eec4eebb31535c37ef0fb93fb', '25beaf1f03675881ceff2ea64fe3eaa7'),
      ('public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)', '5c12cd699ecf4e1128d49886f6567b3c', 'a667f71c5f574bb04aaf464f49ac00d8'),
      ('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)', '7365d2ee522b8a2f176a0fe4f912f7e9', 'ea9fc71b57b41f45edcb6f2b070971dd'),
      ('public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)', '0527a7e8a6c31bec0df4c6dfa8949ef0', '2b5bbc7644b16ffaaad679424ea5869f'),
      ('public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)', '8171228415bbb5e37783651e21679a65', '6db64b5072c7714cb13deb7944713cc1'),
      ('public.mural_vaga_concluir(uuid,uuid)', '525186a0f5e02a0ab814be86f1e34102', 'f74174a53aea9ed04616069b766c8079'),
      ('public.mural_vaga_virar_card(uuid,uuid)', 'fba6f3deefe5c7809183b31cb13acb49', 'ae98ee11bb4779783a30b4bbed9406e1')
    ) AS w(sig, antes, depois)
  LOOP
    v_q := v_m->>r.sig;
    IF v_q = r.antes THEN v_f_antes := v_f_antes + 1;
    ELSIF v_q = r.depois THEN v_f_depois := v_f_depois + 1;
    ELSE v_f_outro := v_f_outro || (replace(r.sig, 'public.', '') || '(vivo=' || coalesce(v_q, 'ausente') || ')');
    END IF;
  END LOOP;

  -- cada tabela tem EXATAMENTE a policy `<tabela>_sel` (SELECT, permissiva, para public, sem WITH CHECK). O `qual` é lido sem o `public.` (o texto depende do
  -- search_path de quem pergunta) e comparado por IGUALDADE: ANTES = só a loja (68º); DEPOIS = a loja E o Ver do Mural (992000). Qualquer outro texto = INESPERADO.
  FOR r IN SELECT t.tab FROM (VALUES ('mural_vagas'), ('mural_adesivos'), ('mural_referencias'), ('mural_referencias_arranjo'), ('mural_aparencia'), ('mural_pedidos_troca')) AS t(tab)
  LOOP
    SELECT count(*) INTO v_n FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = r.tab;
    SELECT replace(coalesce(p.qual, ''), 'public.', ''),
           (p.cmd = 'SELECT' AND p.permissive = 'PERMISSIVE' AND p.roles = '{public}'::name[] AND p.with_check IS NULL)
      INTO v_q, v_ok
      FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = r.tab AND p.policyname = r.tab || '_sel';
    SELECT c.relrowsecurity, c.relforcerowsecurity INTO v_rls, v_force FROM pg_class c WHERE c.oid = to_regclass('public.' || r.tab);
    IF NOT FOUND OR v_q IS NULL THEN
      v_p_outro := v_p_outro || (r.tab || ':policy_ausente(' || v_n || '_no_total)');
    ELSIF v_n <> 1 THEN
      v_p_outro := v_p_outro || (r.tab || ':policy_a_mais(' || v_n || '_no_total)');
    ELSIF NOT coalesce(v_ok, false) THEN
      v_p_outro := v_p_outro || (r.tab || ':comando_papeis_ou_with_check_diferentes');
    ELSIF NOT coalesce(v_rls, false) THEN
      v_p_outro := v_p_outro || (r.tab || ':RLS_desligada');
    ELSIF v_q = '(tenant_id = get_user_tenant_id())' THEN
      v_p_antes := v_p_antes + 1;
    ELSIF v_q = '((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view(''criacao_mural''::text) AS user_can_view))' THEN
      v_p_depois := v_p_depois + 1;
    ELSE
      v_p_outro := v_p_outro || (r.tab || ':qual=' || left(v_q, 120));
    END IF;
  END LOOP;

  v_est := CASE
    WHEN v_f_antes = 14 AND v_p_antes = 6 THEN 'ANTES'
    WHEN v_f_depois = 14 AND v_p_depois = 6 THEN 'DEPOIS'
    ELSE 'INESPERADO' END;

  -- nada de Mural que o kit não conhece (7ª tabela, função ou gatilho de uma frente nova = o kit está desatualizado)
  SELECT coalesce(array_agg(c.relname::text ORDER BY c.relname), ARRAY[]::text[]) INTO v_tab_extras
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'm', 'p', 'f', 'S') AND c.relname LIKE 'mural%'
     AND c.relname NOT IN ('mural_vagas', 'mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia', 'mural_pedidos_troca');
  SELECT coalesce(array_agg(p.oid::regprocedure::text ORDER BY p.oid::regprocedure::text), ARRAY[]::text[]) INTO v_fn_extras
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(_|fn_)?mural'
     AND p.oid NOT IN (SELECT to_regprocedure(k)::oid FROM jsonb_object_keys(v_m) AS k WHERE to_regprocedure(k) IS NOT NULL);
  SELECT count(*) INTO v_mural_tabelas FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'mural%';
  SELECT count(*) INTO v_mural_pub FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename LIKE 'mural%';

  IF cardinality(v_tab_extras) > 0 OR cardinality(v_fn_extras) > 0 OR cardinality(v_f_outro) > 0 OR cardinality(v_p_outro) > 0 THEN
    v_est := 'INESPERADO';
  END IF;
  v_sit := CASE v_est WHEN 'ANTES' THEN 'PRE-IDA' WHEN 'DEPOIS' THEN 'POS-IDA' ELSE 'INESPERADO' END;
  v_ordem := CASE WHEN v_est IN ('ANTES', 'DEPOIS') THEN 'OK' ELSE 'PARE' END;

  RAISE INFO 'RESULTADO m992000 %', v_est;
  RAISE INFO 'RESULTADO ordem %', v_ordem;
  RAISE INFO 'RESULTADO situacao %', v_sit;
  RAISE INFO 'RESULTADO wrappers_antes %', v_f_antes;
  RAISE INFO 'RESULTADO wrappers_depois %', v_f_depois;
  RAISE INFO 'RESULTADO policies_antes %', v_p_antes;
  RAISE INFO 'RESULTADO policies_depois %', v_p_depois;
  RAISE INFO 'RESULTADO mural_tabelas %', v_mural_tabelas;
  RAISE INFO 'RESULTADO mural_realtime %', v_mural_pub;
  RAISE INFO 'RESULTADO mural_extras %', coalesce(nullif(array_to_string(v_tab_extras || v_fn_extras, ';'), ''), 'nenhum');

  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  -- (3b) DONOS e FORCE ROW LEVEL SECURITY: o MESMO predicado da guarda da ida (sem `relkind`, sem filtro por nome de função: o corpo da função e o nome dos gatilhos)
  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  SELECT coalesce(array_agg(DISTINCT pg_get_userbyid(c.relowner)::text), ARRAY[]::text[]) INTO v_dono_tab
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
     AND c.relname IN ('mural_vagas', 'mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia', 'mural_pedidos_troca');
  IF cardinality(v_dono_tab) <> 1 THEN v_donos_falhas := v_donos_falhas || ('tabelas_com_donos_diferentes_ou_ausentes:' || array_to_string(v_dono_tab, ',')); END IF;
  IF cardinality(v_dono_tab) = 1 THEN
    SELECT c.relowner INTO v_dono_oid FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'mural_vagas';
  END IF;
  SELECT coalesce(array_agg(c.relname::text ORDER BY c.relname), ARRAY[]::text[]) INTO v_force_tabs
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relforcerowsecurity
     AND c.relname IN ('mural_vagas', 'mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia', 'mural_pedidos_troca');
  IF cardinality(v_force_tabs) > 0 THEN v_donos_falhas := v_donos_falhas || ('FORCE_RLS_ligado:' || array_to_string(v_force_tabs, ',')); END IF;
  -- toda função DEFINER de `public` cujo corpo cita as 6 tabelas e a função de cada gatilho do pedido (o mesmo `WHERE` da guarda); `v_dono_oid` só existe se as 6 tabelas têm 1 dono só
  -- (senão a falha acima já é PARE e não há "dono das tabelas" contra o qual comparar)
  SELECT coalesce(array_agg(DISTINCT pg_get_userbyid(p.proowner)::text), ARRAY[]::text[]),
         coalesce(array_agg(DISTINCT p.oid::regprocedure::text ORDER BY p.oid::regprocedure::text) FILTER (WHERE p.proowner <> v_dono_oid), ARRAY[]::text[])
    INTO v_dono_fn, v_fn_dono_outro
    FROM pg_proc p
   WHERE p.prosecdef
     AND ((p.pronamespace = 'public'::regnamespace AND p.prosrc ~ 'mural_(vagas|adesivos|referencias|aparencia|pedidos_troca)')
          OR p.oid IN (SELECT t.tgfoid FROM pg_trigger t WHERE NOT t.tgisinternal
                        AND t.tgname IN ('trg_mural_pedido_velho', 'trg_mural_pedido_unico', 'trg_mural_pedido_confirma_anterior', 'trg_mural_aparencia_unica', 'trg_mural_referencias_arranjo_unico')));
  IF cardinality(v_fn_dono_outro) > 0 THEN v_donos_falhas := v_donos_falhas || ('funcao_DEFINER_com_dono_diferente_do_das_tabelas:' || array_to_string(v_fn_dono_outro, ',')); END IF;
  -- INFORMATIVO (nunca PARE: a ida aceita): função do Mural sem DEFINER lê as 6 tabelas sujeita à policy nova
  SELECT coalesce(array_agg(p.oid::regprocedure::text ORDER BY p.oid::regprocedure::text), ARRAY[]::text[]) INTO v_nodef_fns
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(_|fn_)?mural' AND NOT p.prosecdef;
  RAISE INFO 'RESULTADO donos %', CASE WHEN cardinality(v_donos_falhas) = 0 THEN 'OK' ELSE 'PARE' END;
  RAISE INFO 'RESULTADO donos_falhas %', coalesce(nullif(array_to_string(v_donos_falhas, ';'), ''), 'nenhuma');
  RAISE INFO 'RESULTADO dono_tabelas %', coalesce(nullif(array_to_string(v_dono_tab, ','), ''), 'nenhum');
  RAISE INFO 'RESULTADO dono_funcoes %', coalesce(nullif(array_to_string(v_dono_fn, ','), ''), 'nenhum');
  RAISE INFO 'RESULTADO funcoes_mural_sem_definer %', coalesce(nullif(array_to_string(v_nodef_fns, ','), ''), 'nenhuma');

  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  -- (4) CONTAGENS e atividade (INFORMATIVO: nunca PARE; só `confere_contagem` da ida usa as 5 primeiras)
  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  SELECT count(*) INTO v_lojas FROM public.tenants;
  SELECT count(*) INTO v_modelos FROM public.modelos;
  SELECT count(*) INTO v_colecoes FROM public.colecoes;
  SELECT count(*) INTO v_subcol FROM public.colecao_subcolecoes;
  SELECT count(*) INTO v_audit_total FROM public.audit_log;
  FOR r IN SELECT unnest(ARRAY['mural_vagas', 'mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia', 'mural_pedidos_troca']) AS t
  LOOP
    IF to_regclass('public.' || r.t) IS NOT NULL THEN
      EXECUTE format('SELECT count(*) FROM public.%I', r.t) INTO v_n_tab;
      v_mural_linhas := v_mural_linhas + v_n_tab;
    END IF;
  END LOOP;

  -- pessoas: ativas e que NÃO são admin da loja / super admin (quem administra passa por tudo e não perde nada). Permissão EFETIVA = `_perm_efetiva` (a linha da pessoa vence a do papel).
  SELECT count(*) INTO v_pessoas FROM public.users u
   WHERE u.ativo IS DISTINCT FROM false
     AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = u.id AND ur.role::text IN ('admin', 'tenant_admin', 'super_admin'));
  SELECT count(*) INTO v_edit_plan FROM public.users u
   WHERE u.ativo IS DISTINCT FROM false
     AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = u.id AND ur.role::text IN ('admin', 'tenant_admin', 'super_admin'))
     AND EXISTS (SELECT 1 FROM public._perm_efetiva(u.id) e WHERE e.pagina = 'criacao_planejamento' AND e.pode_editar);
  SELECT count(*) INTO v_ve_plan FROM public.users u
   WHERE u.ativo IS DISTINCT FROM false
     AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = u.id AND ur.role::text IN ('admin', 'tenant_admin', 'super_admin'))
     AND EXISTS (SELECT 1 FROM public._perm_efetiva(u.id) e WHERE e.pagina = 'criacao_planejamento' AND e.pode_ver);
  -- a chave ANTIGA de aprovar troca (`criacao_planejamento:aprovar_troca_lancamento`): linhas diretas, papéis e pessoas com ela EFETIVA (editar)
  SELECT count(DISTINCT up.user_id) INTO v_ant_users FROM public.user_permissions up
   WHERE up.pagina = 'criacao_planejamento:aprovar_troca_lancamento' AND (up.pode_ver OR up.pode_editar);
  SELECT count(DISTINCT pp.papel_id) INTO v_ant_papeis FROM public.papel_permissoes pp
   WHERE pp.pagina = 'criacao_planejamento:aprovar_troca_lancamento' AND (pp.pode_ver OR pp.pode_editar);
  SELECT count(*) INTO v_ant_pessoas FROM public.users u
   WHERE u.ativo IS DISTINCT FROM false
     AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = u.id AND ur.role::text IN ('admin', 'tenant_admin', 'super_admin'))
     AND EXISTS (SELECT 1 FROM public._perm_efetiva(u.id) e WHERE e.pagina = 'criacao_planejamento:aprovar_troca_lancamento' AND e.pode_editar);
  -- o Mural NOVO (esperado 0 na ida; depois da ida e do site novo, quem administra vai dando acesso e o número sobe)
  SELECT count(DISTINCT up.user_id) INTO v_novo_users FROM public.user_permissions up
   WHERE (up.pagina = 'criacao_mural' OR up.pagina LIKE 'criacao\_mural:%') AND (up.pode_ver OR up.pode_editar);
  SELECT count(DISTINCT pp.papel_id) INTO v_novo_papeis FROM public.papel_permissoes pp
   WHERE (pp.pagina = 'criacao_mural' OR pp.pagina LIKE 'criacao\_mural:%') AND (pp.pode_ver OR pp.pode_editar);
  -- pedidos de troca esperando (ficam esperando até alguém com a opção "Aprovar troca de lançamento" decidir)
  IF to_regclass('public.mural_pedidos_troca') IS NOT NULL THEN
    EXECUTE $q$ SELECT count(*), count(*) FILTER (WHERE status = 'pendente') FROM public.mural_pedidos_troca $q$ INTO v_ped, v_ped_pend;
    EXECUTE $q$ SELECT coalesce(left(string_agg(x.quem || ' (' || x.n || ')', ', ' ORDER BY x.n DESC, x.quem), 200), '')
                  FROM (SELECT coalesce(nullif(btrim(pedido_por_nome), ''), '?') AS quem, count(*) AS n
                          FROM public.mural_pedidos_troca WHERE status = 'pendente' GROUP BY 1) x $q$
      INTO v_ped_quem;
  END IF;

  SELECT count(*) INTO v_cons_ativas FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid();
  SELECT count(*) INTO v_tx_longas FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid();
  SELECT count(*) INTO v_con_abertas FROM pg_stat_activity WHERE datname = current_database();
  SELECT count(*) INTO v_a15 FROM public.audit_log WHERE created_at >= now() - interval '15 minutes';
  SELECT count(*) INTO v_a1h FROM public.audit_log WHERE created_at >= now() - interval '1 hour';

  RAISE INFO 'RESULTADO lojas %', v_lojas;
  RAISE INFO 'RESULTADO modelos %', v_modelos;
  RAISE INFO 'RESULTADO colecoes %', v_colecoes;
  RAISE INFO 'RESULTADO subcolecoes %', v_subcol;
  RAISE INFO 'RESULTADO audit_log %', v_audit_total;
  RAISE INFO 'RESULTADO mural_linhas %', v_mural_linhas;
  RAISE INFO 'RESULTADO pessoas_ativas_sem_admin %', v_pessoas;
  RAISE INFO 'RESULTADO editam_planejamento %', v_edit_plan;
  RAISE INFO 'RESULTADO veem_planejamento %', v_ve_plan;
  RAISE INFO 'RESULTADO chave_antiga_usuarios %', v_ant_users;
  RAISE INFO 'RESULTADO chave_antiga_papeis %', v_ant_papeis;
  RAISE INFO 'RESULTADO chave_antiga_pessoas %', v_ant_pessoas;
  RAISE INFO 'RESULTADO mural_novo_usuarios %', v_novo_users;
  RAISE INFO 'RESULTADO mural_novo_papeis %', v_novo_papeis;
  RAISE INFO 'RESULTADO mural_pedidos %', v_ped;
  RAISE INFO 'RESULTADO mural_pedidos_pendentes %', v_ped_pend;
  RAISE INFO 'QUEM_PEDIDOS %', coalesce(nullif(v_ped_quem, ''), 'ninguem');
  RAISE INFO 'RESULTADO consultas_ativas %', v_cons_ativas;
  RAISE INFO 'RESULTADO transacoes_longas %', v_tx_longas;
  RAISE INFO 'RESULTADO conexoes_abertas %', v_con_abertas;
  RAISE INFO 'RESULTADO auditoria_15min %', v_a15;
  RAISE INFO 'RESULTADO auditoria_1h %', v_a1h;

  -- linhas fora do esperado (o passo0.sh as mostra)
  IF cardinality(v_f_outro) > 0 THEN RAISE INFO 'INESPERADO wrappers da 992000 em texto desconhecido: %', array_to_string(v_f_outro, '; '); END IF;
  IF cardinality(v_p_outro) > 0 THEN RAISE INFO 'INESPERADO policies de leitura do Mural: %', array_to_string(v_p_outro, '; '); END IF;
  IF v_est = 'INESPERADO' AND cardinality(v_f_outro) = 0 AND cardinality(v_p_outro) = 0 THEN
    RAISE INFO 'INESPERADO 992000 em estado MISTO ou com extras: wrappers antes=%/depois=% (de 14), policies antes=%/depois=% (de 6), extras do Mural=%',
      v_f_antes, v_f_depois, v_p_antes, v_p_depois, coalesce(nullif(array_to_string(v_tab_extras || v_fn_extras, ';'), ''), 'nenhum');
  END IF;
  IF cardinality(v_ant_falhas) > 0 THEN RAISE INFO 'INESPERADO deploy anterior (68o) incompleto ou diferente: %', array_to_string(v_ant_falhas, '; '); END IF;
  IF cardinality(v_dep_faltam) > 0 THEN RAISE INFO 'INESPERADO dependencias da 992000: %', array_to_string(v_dep_faltam, '; '); END IF;
  IF cardinality(v_donos_falhas) > 0 THEN RAISE INFO 'INESPERADO donos/FORCE RLS: %', array_to_string(v_donos_falhas, '; '); END IF;
END
$$;

ROLLBACK;
