-- Inverso de supabase/migrations/20261231992000_mural_permissao_propria.sql (Mural: a permissao PROPRIA do Mural, banco).
-- O que faz: devolve os 14 wrappers `mural_*` ao texto EXATO do 68o (o portao volta a olhar `criacao_planejamento`, e a aprovacao volta a ser a chave antiga `criacao_planejamento:aprovar_troca_lancamento`)
--   e as 6 policies `<tabela>_sel` de leitura das tabelas do Mural ao `USING (tenant_id = get_user_tenant_id())` (por ALTER POLICY, mesmo nome, mesmo comando, mesmos papeis; nunca DROP+CREATE).
--   Os 15 `_core`, `mural_vagas_plano`, o Realtime, a Auditoria e todos os dados ficam como estao: NENHUMA linha de `user_permissions`/`papel_permissoes` e inserida, mudada ou apagada, e nenhum dado do Mural muda.
--   As linhas de permissao que o admin salvou depois da ida (as chaves `criacao_mural...`) ficam no banco, sem efeito no 68o; o 1o Salvar de permissoes depois da ida pode ter apagado a linha antiga
--   de aprovar a troca (quem a tinha volta sem ela: so o admin aprova ate reconceder). O 68o volta a ler so as chaves de antes, e a leitura das 6 tabelas volta a exigir so a loja.
-- Guarda (nada muda se falhar, `mural_perm_down`): cada um dos 14 wrappers esta no md5 de DEPOIS (o desta migration) OU ja no de ANTES (o do 68o); `mural_vagas_plano` esta no md5 `a4d0f6175038f8cd0f4b64d03c23be3e`;
--   cada uma das 6 tabelas tem EXATAMENTE a policy `<tabela>_sel` (SELECT, permissiva, para public, sem WITH CHECK) e o `qual` dela e IGUAL ao do 68o OU IGUAL ao da ida (loja E Ver do Mural; igualdade de texto, sem LIKE nem filtro por OR). Wrapper ausente ou em outro texto,
--   policy a mais, ausente, ou de outro texto (inclusive alargado por OR, NOT, IS NOT FALSE) = recusa (P0001). A guarda tambem confere o dono e o FORCE ROW LEVEL SECURITY: as 6 tabelas tem o MESMO dono, nenhuma tem FORCE e toda funcao DEFINER que as le (e a dos gatilhos do pedido) pertence a esse dono; outro estado = recusa. Idempotente: sobre o estado de ANTES nao muda nada (cada wrapper e trocado pelo mesmo texto; a policy que ja esta no `qual` do 68o e pulada, sem ALTER e sem trava).
--   Aceita estado misto (so alguns wrappers ou so algumas policies ja desfeitos) e termina o resto.
-- Pos-condicao: os 14 no md5 de ANTES, a ACL intacta (authenticated executa; anon e PUBLIC nao), `mural_vagas_plano` intacta, e as 6 policies com o `qual` EXATO do 68o (1 policy por tabela, RLS ligada).
-- Travas: os 14 CREATE OR REPLACE FUNCTION so mexem no catalogo (nenhuma trava de tabela). O ALTER POLICY dispara o hook supautils (policy_grants) = AccessExclusive nas 23 tabelas de auth/storage/realtime
--   (no 1o ALTER) E na tabela do Mural que esta sendo alterada (a cada ALTER), tudo ATE O COMMIT (login, upload, Realtime e a leitura e a escrita do Mural esperam): por isso as 6 policies sao o ULTIMO bloco antes do COMMIT. HORARIO CALMO; 55P03 ou 40P01 = nada mudou, rodar o arquivo de novo.
--   A janela e de ms SO SEM DISPUTA: cada trava pedida espera ate o lock_timeout. Para a espera acontecer ANTES de prender o login, o bloco das policies pede primeiro as tabelas do Mural que ainda tem ALTER a fazer (LOCK TABLE, de uma vez so, com lock_timeout
--   proprio de 1s, mais curto que o 1500ms do arquivo): se uma estiver ocupada, a volta desiste sem ter prendido auth/storage/realtime. Pior caso, com disputa: 1s por trava pedida (29), limitado pelo transaction_timeout de 30s. Sobre o estado de ANTES nao ha ALTER, nem LOCK TABLE, nem trava.
-- Ordem (LIFO): SITE primeiro (o site novo usa as chaves novas), depois ESTE, depois o inverso da 991000 e os demais (940000..990000). Com a 992000 viva, os inversos da 940000, 950000, 960000, 970000 e 990000 RECUSAM (texto inesperado):
--   desfaca ESTE antes deles. O inverso da 980000 e o da 991000 nao tocam os wrappers e rodam em qualquer ordem em relacao a este.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public.mural_cancelar_troca(uuid)                                                  ANTES 80013ed28517bd5f400d91015fb511b1  DEPOIS 4b089f1abe281370d71924d6be4b9657
--   public.mural_confirmar_resultado_troca(uuid)                                       ANTES d76509100864bdc5fa2acc47796b16e5  DEPOIS 2012e8c370fa877658f11f53d68cea47
--   public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)                             ANTES bad18a32841436271b63f4ec08edf1d4  DEPOIS d5599311aae4edff2d619808a59db4c9
--   public.mural_decidir_troca(uuid,boolean,text)                                      ANTES b5e5bb4f387fd40ea547ccad030fa18e  DEPOIS 41ea104766648d92a5058c9809d07221
--   public.mural_excluir_adesivo(uuid)                                                 ANTES 7ba41d4f41567e96011ebb6996d48694  DEPOIS 56612b4875043b3fb27568a835e82562
--   public.mural_excluir_vaga(uuid)                                                    ANTES d97c066596cd5f6e0cc3801e98bb0e03  DEPOIS 9c316b8bb24143f44911cb68f4b3f21d
--   public.mural_limpar_aparencia(uuid,uuid,text,integer)                              ANTES 716952aec4925e7b7cacc7ec1a90c6c0  DEPOIS 33edeaf324ab125847a9fc92b4aced28
--   public.mural_pedir_troca(uuid,uuid,uuid,text,text)                                 ANTES 4d95079eec4eebb31535c37ef0fb93fb  DEPOIS 25beaf1f03675881ceff2ea64fe3eaa7
--   public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)                   ANTES 5c12cd699ecf4e1128d49886f6567b3c  DEPOIS a667f71c5f574bb04aaf464f49ac00d8
--   public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)      ANTES 7365d2ee522b8a2f176a0fe4f912f7e9  DEPOIS ea9fc71b57b41f45edcb6f2b070971dd
--   public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)          ANTES 0527a7e8a6c31bec0df4c6dfa8949ef0  DEPOIS 2b5bbc7644b16ffaaad679424ea5869f
--   public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)     ANTES 8171228415bbb5e37783651e21679a65  DEPOIS 6db64b5072c7714cb13deb7944713cc1
--   public.mural_vaga_concluir(uuid,uuid)                                              ANTES 525186a0f5e02a0ab814be86f1e34102  DEPOIS f74174a53aea9ed04616069b766c8079
--   public.mural_vaga_virar_card(uuid,uuid)                                            ANTES fba6f3deefe5c7809183b31cb13acb49  DEPOIS ae98ee11bb4779783a30b4bbed9406e1
--   public.mural_vagas_plano(uuid,uuid)                                                          NAO MUDA  a4d0f6175038f8cd0f4b64d03c23be3e
--   as 6 policies `<tabela>_sel` (qual EXATO, sem o `public.`)                                   DEPOIS ((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view('criacao_mural'::text) AS user_can_view))  ->  ANTES (tenant_id = get_user_tenant_id())
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: cada wrapper no texto da ida (DEPOIS) ou ja no do 68o (ANTES), `mural_vagas_plano` intacta e cada policy no `qual` da ida ou no do 68o
-- ======================================================================================================================================
DO $guarda$
DECLARE
  r record;
  v text;
  n integer;
  v_antes constant text := '(tenant_id = get_user_tenant_id())';
  v_depois constant text := '((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view(''criacao_mural''::text) AS user_can_view))';
  v_dono oid;
  v_dono_t oid;
  v_forca boolean;
BEGIN
  IF to_regprocedure('public.mural_vagas_plano(uuid,uuid)') IS NULL
     OR md5(pg_get_functiondef(to_regprocedure('public.mural_vagas_plano(uuid,uuid)'))) IS DISTINCT FROM 'a4d0f6175038f8cd0f4b64d03c23be3e' THEN
    RAISE EXCEPTION 'mural_perm_down: public.mural_vagas_plano(uuid,uuid) ausente ou com texto inesperado - outra frente mexeu; confira (nada foi mudado)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT w.sig, w.antes, w.depois FROM (VALUES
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
  ) AS w(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'mural_perm_down: % ausente - a ida do Mural nao esta aplicada (nada foi mudado)', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'mural_perm_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes (nada foi mudado)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 6 policies de leitura: EXATAMENTE a `<tabela>_sel` (SELECT, permissiva, para public, sem WITH CHECK), com o `qual` IGUAL ao do 68o (so a loja) ou IGUAL ao da ida (a loja E o Ver do Mural); o `qual` e lido sem o `public.` (o texto muda com o search_path).
  -- Cada tabela tambem: sem FORCE ROW LEVEL SECURITY e com o MESMO dono das outras (a leitura por dentro depende de o dono estar fora da RLS).
  FOR r IN SELECT t.tab FROM (VALUES ('mural_vagas'), ('mural_adesivos'), ('mural_referencias'), ('mural_referencias_arranjo'), ('mural_aparencia'), ('mural_pedidos_troca')) AS t(tab) LOOP
    IF to_regclass('public.' || r.tab) IS NULL THEN
      RAISE EXCEPTION 'mural_perm_down: tabela public.% ausente - a ida do Mural nao esta aplicada (nada foi mudado)', r.tab USING ERRCODE = 'P0001';
    END IF;
    SELECT count(*)::integer INTO n FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = r.tab;
    IF NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = r.tab AND p.policyname = r.tab || '_sel') THEN
      RAISE EXCEPTION 'mural_perm_down: policy % ausente (nada foi mudado)', r.tab || '_sel' USING ERRCODE = 'P0001';
    END IF;
    IF n <> 1 THEN
      RAISE EXCEPTION 'mural_perm_down: policy a mais em public.% (% no total; so a %_sel pode existir) - outra frente mexeu; confira (nada foi mudado)', r.tab, n, r.tab USING ERRCODE = 'P0001';
    END IF;
    SELECT replace(coalesce(p.qual, ''), 'public.', '') INTO v FROM pg_policies p
     WHERE p.schemaname = 'public' AND p.tablename = r.tab AND p.policyname = r.tab || '_sel' AND p.cmd = 'SELECT' AND p.permissive = 'PERMISSIVE' AND p.roles = '{public}'::name[] AND p.with_check IS NULL;
    IF v IS NULL OR v NOT IN (v_antes, v_depois) THEN
      RAISE EXCEPTION 'mural_perm_down: policy % com texto ou formato inesperado (qual %) - outra frente mexeu; confira (nada foi mudado)', r.tab || '_sel', coalesce(v, '(comando, papeis ou WITH CHECK diferentes)') USING ERRCODE = 'P0001';
    END IF;
    SELECT c.relowner, c.relforcerowsecurity INTO v_dono_t, v_forca FROM pg_class c WHERE c.oid = to_regclass('public.' || r.tab);
    IF v_forca THEN
      RAISE EXCEPTION 'mural_perm_down: FORCE ROW LEVEL SECURITY ligado em public.% - o dono das funcoes DEFINER fica sujeito a RLS; confira (nada foi mudado)', r.tab USING ERRCODE = 'P0001';
    END IF;
    IF v_dono IS NULL THEN
      v_dono := v_dono_t;
    ELSIF v_dono_t <> v_dono THEN
      RAISE EXCEPTION 'mural_perm_down: as 6 tabelas do Mural tem donos diferentes (public.% e de %, as anteriores de %) - a leitura por dentro depende de um dono so, fora da RLS; confira (nada foi mudado)', r.tab, v_dono_t::regrole, v_dono::regrole USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- toda funcao DEFINER que le as 6 tabelas (pelo nome no corpo) e a funcao dos gatilhos do pedido tem o dono das tabelas
  SELECT string_agg(DISTINCT p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) INTO v
    FROM pg_proc p
   WHERE p.prosecdef AND p.proowner <> v_dono
     AND ((p.pronamespace = 'public'::regnamespace AND p.prosrc ~ 'mural_(vagas|adesivos|referencias|aparencia|pedidos_troca)')
          OR p.oid IN (SELECT t.tgfoid FROM pg_trigger t WHERE NOT t.tgisinternal
                        AND t.tgname IN ('trg_mural_pedido_velho', 'trg_mural_pedido_unico', 'trg_mural_pedido_confirma_anterior', 'trg_mural_aparencia_unica', 'trg_mural_referencias_arranjo_unico')));
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'mural_perm_down: funcao DEFINER com dono diferente do das 6 tabelas do Mural (%) - confira (nada foi mudado)', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) OS 14 WRAPPERS (o texto do 68o, copiado de pg_get_functiondef antes da ida; sem comentario dentro dos corpos)
-- ======================================================================================================================================
-- mural_cancelar_troca
CREATE OR REPLACE FUNCTION public.mural_cancelar_troca(_pedido_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  PERFORM public._mural_cancelar_troca_core(_pedido_id);
END
$function$;

-- mural_confirmar_resultado_troca
CREATE OR REPLACE FUNCTION public.mural_confirmar_resultado_troca(_pedido_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  PERFORM public._mural_confirmar_resultado_troca_core(_pedido_id);
END
$function$;

-- mural_criar_vaga
CREATE OR REPLACE FUNCTION public.mural_criar_vaga(_colecao_id uuid, _subcolecao_id uuid, _semana text, _grupo text, _artigo_id uuid, _nome_provisorio text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  RETURN public._mural_criar_vaga_core(_colecao_id, _subcolecao_id, _semana, _grupo, _artigo_id, _nome_provisorio);
END
$function$;

-- mural_decidir_troca
CREATE OR REPLACE FUNCTION public.mural_decidir_troca(_pedido_id uuid, _aprovar boolean, _motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento:aprovar_troca_lancamento');
  RETURN public._mural_decidir_troca_core(_pedido_id, _aprovar, _motivo);
END
$function$;

-- mural_excluir_adesivo
CREATE OR REPLACE FUNCTION public.mural_excluir_adesivo(_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  PERFORM public._mural_excluir_adesivo_core(public.get_user_tenant_id(), _id);
END
$function$;

-- mural_excluir_vaga
CREATE OR REPLACE FUNCTION public.mural_excluir_vaga(_vaga_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  PERFORM public._mural_excluir_vaga_core(_vaga_id);
END
$function$;

-- mural_limpar_aparencia
CREATE OR REPLACE FUNCTION public.mural_limpar_aparencia(_colecao_id uuid, _subcolecao_id uuid, _alvo text, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  RETURN public._mural_limpar_aparencia_core(public.get_user_tenant_id(), _colecao_id, _subcolecao_id, _alvo, _rev_base);
END
$function$;

-- mural_pedir_troca
CREATE OR REPLACE FUNCTION public.mural_pedir_troca(_modelo_id uuid, _para_colecao_id uuid, _para_subcolecao_id uuid, _para_semana text, _motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  RETURN public._mural_pedir_troca_core(_modelo_id, _para_colecao_id, _para_subcolecao_id, _para_semana, _motivo);
END
$function$;

-- mural_redimensionar_adesivo
CREATE OR REPLACE FUNCTION public.mural_redimensionar_adesivo(_id uuid, _largura numeric, _altura numeric, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  RETURN public._mural_redimensionar_adesivo_core(public.get_user_tenant_id(), _id, _largura, _altura, _rev_base);
END
$function$;

-- mural_salvar_adesivo
CREATE OR REPLACE FUNCTION public.mural_salvar_adesivo(_id uuid, _colecao_id uuid, _subcolecao_id uuid, _x numeric, _y numeric, _texto text, _cor text, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  RETURN public._mural_salvar_adesivo_core(public.get_user_tenant_id(), _id, _colecao_id, _subcolecao_id, _x, _y, _texto, _cor, _rev_base);
END
$function$;

-- mural_salvar_aparencia
CREATE OR REPLACE FUNCTION public.mural_salvar_aparencia(_colecao_id uuid, _subcolecao_id uuid, _alvo text, _cor_fundo text, _cor_titulo text, _fonte_titulo text, _tamanho_titulo text, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  RETURN public._mural_salvar_aparencia_core(public.get_user_tenant_id(), _colecao_id, _subcolecao_id, _alvo, _cor_fundo, _cor_titulo, _fonte_titulo, _tamanho_titulo, _rev_base);
END
$function$;

-- mural_salvar_referencias
CREATE OR REPLACE FUNCTION public.mural_salvar_referencias(_colecao_id uuid, _subcolecao_id uuid, _ordem text[], _escondidas text[], _adicionar text[], _remover uuid[], _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  RETURN public._mural_salvar_referencias_core(public.get_user_tenant_id(), _colecao_id, _subcolecao_id, _ordem, _escondidas, _adicionar, _remover, _rev_base);
END
$function$;

-- mural_vaga_concluir
CREATE OR REPLACE FUNCTION public.mural_vaga_concluir(_vaga_id uuid, _modelo_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  PERFORM public._mural_vaga_concluir_core(_vaga_id, _modelo_id);
END
$function$;

-- mural_vaga_virar_card
CREATE OR REPLACE FUNCTION public.mural_vaga_virar_card(_vaga_id uuid, _slot_plano_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  RETURN public._mural_vaga_virar_card_core(_vaga_id, _slot_plano_id);
END
$function$;

-- ======================================================================================================================================
-- 2) POS-CONDICAO DOS WRAPPERS
-- ======================================================================================================================================
DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT w.sig, w.antes FROM (VALUES
      ('public.mural_cancelar_troca(uuid)', '80013ed28517bd5f400d91015fb511b1'),
      ('public.mural_confirmar_resultado_troca(uuid)', 'd76509100864bdc5fa2acc47796b16e5'),
      ('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)', 'bad18a32841436271b63f4ec08edf1d4'),
      ('public.mural_decidir_troca(uuid,boolean,text)', 'b5e5bb4f387fd40ea547ccad030fa18e'),
      ('public.mural_excluir_adesivo(uuid)', '7ba41d4f41567e96011ebb6996d48694'),
      ('public.mural_excluir_vaga(uuid)', 'd97c066596cd5f6e0cc3801e98bb0e03'),
      ('public.mural_limpar_aparencia(uuid,uuid,text,integer)', '716952aec4925e7b7cacc7ec1a90c6c0'),
      ('public.mural_pedir_troca(uuid,uuid,uuid,text,text)', '4d95079eec4eebb31535c37ef0fb93fb'),
      ('public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)', '5c12cd699ecf4e1128d49886f6567b3c'),
      ('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)', '7365d2ee522b8a2f176a0fe4f912f7e9'),
      ('public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)', '0527a7e8a6c31bec0df4c6dfa8949ef0'),
      ('public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)', '8171228415bbb5e37783651e21679a65'),
      ('public.mural_vaga_concluir(uuid,uuid)', '525186a0f5e02a0ab814be86f1e34102'),
      ('public.mural_vaga_virar_card(uuid,uuid)', 'fba6f3deefe5c7809183b31cb13acb49')
  ) AS w(sig, antes) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'mural_perm_down_pos: % nao voltou ao texto do 68o', r.sig USING ERRCODE = 'P0001';
    END IF;
    -- a ACL nao mudou: o wrapper segue executavel por authenticated e nunca por anon nem por PUBLIC
    IF NOT has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure(r.sig) AND a.grantee = 0) THEN
      RAISE EXCEPTION 'mural_perm_down_pos: % com EXECUTE fora do padrao (authenticated sim; anon e PUBLIC nao)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF md5(pg_get_functiondef(to_regprocedure('public.mural_vagas_plano(uuid,uuid)'))) IS DISTINCT FROM 'a4d0f6175038f8cd0f4b64d03c23be3e' THEN
    RAISE EXCEPTION 'mural_perm_down_pos: public.mural_vagas_plano(uuid,uuid) mudou' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

-- ======================================================================================================================================
-- 3) AS 6 POLICIES DE LEITURA (o ULTIMO comando antes do COMMIT: o hook supautils prende as tabelas de auth/storage/realtime e as 6 do Mural ate o COMMIT)
-- ======================================================================================================================================
DO $pol$
DECLARE
  r record;
  v text;
  n integer;
  v_antes constant text := '(tenant_id = get_user_tenant_id())';
  v_depois constant text := '((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view(''criacao_mural''::text) AS user_can_view))';
  v_pend text;
BEGIN
  -- a) quais policies ainda estao fora do `qual` do 68o: so essas precisam de ALTER (e de trava)
  FOR r IN SELECT t.tab FROM (VALUES ('mural_vagas'), ('mural_adesivos'), ('mural_referencias'), ('mural_referencias_arranjo'), ('mural_aparencia'), ('mural_pedidos_troca')) AS t(tab) LOOP
    SELECT replace(coalesce(p.qual, ''), 'public.', '') INTO v FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = r.tab AND p.policyname = r.tab || '_sel';
    IF v IS DISTINCT FROM v_antes THEN
      v_pend := coalesce(v_pend || ', ', '') || format('public.%I', r.tab);
    END IF;
  END LOOP;
  -- b) a espera pelas tabelas do Mural acontece ANTES do 1o ALTER: o hook so prende auth/storage/realtime nele, entao uma tabela ocupada faz a volta desistir (55P03) sem ter travado o login.
  --    Sem policy a trocar (reaplicar sobre o ANTES) nada e pedido e nenhuma trava e pega.
  IF v_pend IS NOT NULL THEN
    SET LOCAL lock_timeout = '1s';
    EXECUTE format('LOCK TABLE %s IN ACCESS EXCLUSIVE MODE', v_pend);
  END IF;
  -- c) o ALTER, so onde o `qual` ainda nao e o do 68o; a guarda ja barrou qualquer texto que nao seja o da ida
  FOR r IN SELECT t.tab FROM (VALUES ('mural_vagas'), ('mural_adesivos'), ('mural_referencias'), ('mural_referencias_arranjo'), ('mural_aparencia'), ('mural_pedidos_troca')) AS t(tab) LOOP
    SELECT replace(coalesce(p.qual, ''), 'public.', '') INTO v FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = r.tab AND p.policyname = r.tab || '_sel';
    IF v IS NOT DISTINCT FROM v_depois THEN
      EXECUTE format('ALTER POLICY %I ON public.%I USING (tenant_id = get_user_tenant_id())', r.tab || '_sel', r.tab);
    ELSIF v IS DISTINCT FROM v_antes THEN
      RAISE EXCEPTION 'mural_perm_down_pos: policy % com texto inesperado antes do ALTER (qual %) - nada foi mudado', r.tab || '_sel', coalesce(v, '(ausente)') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- d) pos-condicao: 1 policy por tabela, SELECT, permissiva, para public, sem WITH CHECK, com SO a loja no `qual` (o do 68o, texto exato); RLS ligada
  FOR r IN SELECT t.tab FROM (VALUES ('mural_vagas'), ('mural_adesivos'), ('mural_referencias'), ('mural_referencias_arranjo'), ('mural_aparencia'), ('mural_pedidos_troca')) AS t(tab) LOOP
    SELECT count(*)::integer INTO n FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = r.tab;
    IF n <> 1 THEN
      RAISE EXCEPTION 'mural_perm_down_pos: policy: public.% ficou com % policies (esperado 1)', r.tab, n USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies p
       WHERE p.schemaname = 'public' AND p.tablename = r.tab AND p.policyname = r.tab || '_sel' AND p.cmd = 'SELECT' AND p.permissive = 'PERMISSIVE' AND p.roles = '{public}'::name[] AND p.with_check IS NULL
         AND replace(coalesce(p.qual, ''), 'public.', '') = v_antes
    ) THEN
      RAISE EXCEPTION 'mural_perm_down_pos: policy % nao voltou ao qual do 68o', r.tab || '_sel' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.tab) AND c.relrowsecurity) THEN
      RAISE EXCEPTION 'mural_perm_down_pos: policy: RLS desligada em public.%', r.tab USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pol$;

COMMIT;
