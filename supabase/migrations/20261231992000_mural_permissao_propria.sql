-- Mural em Estilo & Engenharia, permissao PROPRIA (BANCO, Tarefas 2 e 3): os 14 wrappers `mural_*` passam a conferir as chaves do MURAL em vez da pagina do Planejamento, e as 6 policies de LEITURA das tabelas do Mural passam a exigir o Ver do Mural.
-- Origem: pedido do dono (23/dez): o Mural vira um item proprio da tela de permissoes (pagina `criacao_mural`, Ver/Editar, + 6 opcoes liga/desliga) e "ter acesso ao Mural nao e obrigatoriamente poder
-- requisitar troca": pedir a troca e aprovar a troca sao DUAS permissoes separadas (uma pessoa pode ter uma, a outra ou as duas), e nenhuma das duas exige editar o Planejamento.
--
-- O QUE MUDA, parte A (14 funcoes; so o MIOLO do portao): assinatura, tipo de retorno, SECURITY DEFINER, search_path, ACL e a chamada do `_core` ficam EXATAMENTE como estavam; os 15 `_core` NAO mudam.
-- Cada wrapper confere, nesta ordem:
--   1) login (42501 Nao autenticado) e o modulo `criacao` ligado (como antes);
--   2) VER a pagina `criacao_mural` (42501 `sem_permissao_pagina: criacao_mural`): opcao sem o Ver nao faz nada, mesmo herdada de papel;
--   3) EDITAR a chave da ACAO (42501 `sem_permissao_pagina: <chave>`, ASCII; a tela traduz);
--   4) so nas escritas que mexem no conteudo do Planejamento, a BASE: editar `criacao_planejamento` OU `criacao_desenvolvimento` (42501 `sem_permissao_pagina: criacao_planejamento|criacao_desenvolvimento`).
--      A BASE e uma chamada SEPARADA da chave da acao: duas chamadas = E; as chaves de UMA chamada = OU.
-- Pedir, cancelar e confirmar o resultado da troca exigem so `criacao_mural:mover_lancamento`; aprovar/recusar exige so `criacao_mural:aprovar_troca_lancamento`; nenhuma das duas exige a BASE. Ver ou Editar a pagina
-- do Mural, sozinhos, NAO deixam pedir troca. Vagas, adesivos, fotos de referencia e aparencia exigem a opcao E a BASE; o Duplicar (concluir a vaga de Repeticao) exige EDITAR a pagina `criacao_mural` E a BASE.
-- A permissao antiga `criacao_planejamento:aprovar_troca_lancamento` deixa de ser lida (as linhas dela ficam no banco; SEM backfill: esta migration nao insere nem apaga linha de permissao).
-- Admin da loja e super admin passam em tudo (os helpers de permissao ja os liberam). EFEITO IMEDIATO: a partir da ida o Mural comeca FECHADO para todo mundo que nao e admin (nao age e nao le nada das 6 tabelas), ate o admin conceder o Ver e as opcoes na tela de permissoes.
--
--   wrapper                           chave da acao (EDITAR)                    exige a BASE
--   mural_cancelar_troca              criacao_mural:mover_lancamento            nao
--   mural_confirmar_resultado_troca   criacao_mural:mover_lancamento            nao
--   mural_criar_vaga                  criacao_mural:vagas                       sim
--   mural_decidir_troca               criacao_mural:aprovar_troca_lancamento    nao
--   mural_excluir_adesivo             criacao_mural:adesivos                    sim
--   mural_excluir_vaga                criacao_mural:vagas                       sim
--   mural_limpar_aparencia            criacao_mural:aparencia                   sim
--   mural_pedir_troca                 criacao_mural:mover_lancamento            nao
--   mural_redimensionar_adesivo       criacao_mural:adesivos                    sim
--   mural_salvar_adesivo              criacao_mural:adesivos                    sim
--   mural_salvar_aparencia            criacao_mural:aparencia                   sim
--   mural_salvar_referencias          criacao_mural:referencias                 sim
--   mural_vaga_concluir               criacao_mural                             sim
--   mural_vaga_virar_card             criacao_mural:vagas                       sim
--
-- O QUE MUDA, parte B (a LEITURA no servidor): as 6 policies `<tabela>_sel` de mural_vagas, mural_adesivos, mural_referencias, mural_referencias_arranjo, mural_aparencia e mural_pedidos_troca mudam por ALTER POLICY (mesmo nome, mesmo comando,
-- mesmos papeis; nunca DROP+CREATE: a 970000 e os testes as procuram pelo nome) de
--     USING (tenant_id = get_user_tenant_id())
--   para
--     USING (tenant_id = get_user_tenant_id() AND (SELECT public.user_can_view('criacao_mural'))).
-- O `qual` e comparado por IGUALDADE com o texto exato (o do 68o ou o desta migration), na guarda, antes do ALTER e na pos-condicao: nenhum LIKE, nenhum filtro por `OR`; um `qual` alargado (OR, NOT, IS NOT FALSE...) e recusado mesmo contendo a loja e o Ver do Mural.
-- Segue UMA policy por tabela, PERMISSIVA e so de SELECT (nenhuma restritiva: a leitura do Realtime roda sem contexto de loja; nenhuma policy de escrita: authenticated so le, quem escreve sao as RPCs). Quem nao ve o Mural le 0 linhas das 6 tabelas
-- e nao recebe nada ao vivo (INSERT e UPDATE; o DELETE do Realtime nao passa por RLS e leva so o id da linha, em toda tabela com RLS do sistema); admin da loja e super admin passam. NAO mudam: as RPCs e os gatilhos que leem as 6 tabelas por dentro (todos DEFINER: o dono le sem RLS), o Realtime (publicacao e REPLICA IDENTITY intactas) e a Auditoria (le `audit_log`).
--
-- NAO MUDA: `mural_vagas_plano` (leitura do Plan. Tecido; o portao dela fica no `_core`); a guarda confere o md5 dela antes e a pos-condicao depois.
-- DEPENDENCIAS: as 940000..990000 do Mural (os 14 wrappers existem no texto do 68o; cada uma das 6 tabelas tem so a policy `<tabela>_sel`, so com a loja no `qual`) e os helpers de permissao e de modulo vivos; qualquer outro texto de wrapper, policy de outro texto,
-- policy a mais ou ausente = recusa (outra frente mexeu; nada muda). Aplicar DEPOIS da 991000.
-- LEITURA POR DENTRO: as funcoes DEFINER e os gatilhos que leem as 6 tabelas so as enxergam porque o dono delas esta fora da RLS (a policy nova esconderia as linhas de quem estivesse sujeito a ela). A guarda confere: as 6 tabelas tem o MESMO dono, nenhuma tem
-- FORCE ROW LEVEL SECURITY e toda funcao DEFINER que as le (e a dos gatilhos do pedido) pertence a esse dono. Outro estado = recusa (nada muda).
-- DEPLOY: banco ANTES do site (deploy pequeno proprio). Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS (medidas na copia por diferenca de pg_locks, numa txn revertida): os 14 CREATE OR REPLACE FUNCTION so mexem no catalogo (nenhuma trava de tabela). O ALTER POLICY dispara o hook supautils (policy_grants) = AccessExclusive nas 23 tabelas de auth/storage/realtime
-- (no 1o ALTER) E na tabela do Mural que esta sendo alterada (a cada ALTER), tudo ATE O COMMIT (login, upload, Realtime e a leitura e a escrita do Mural esperam): por isso as 6 policies sao o ULTIMO bloco antes do COMMIT. HORARIO CALMO; 55P03 ou 40P01 = nada mudou, rodar o arquivo de novo.
-- A janela e de ms SO SEM DISPUTA: cada trava pedida espera ate o lock_timeout. Para a espera acontecer ANTES de prender o login, o bloco das policies pede primeiro as tabelas do Mural que ainda tem ALTER a fazer (LOCK TABLE, de uma vez so, com lock_timeout
-- proprio de 1s, mais curto que o 1500ms do arquivo): se uma delas estiver ocupada, a ida espera segurando so as do Mural e desiste sem ter prendido auth/storage/realtime. Pior caso, com disputa: 1s por trava pedida (29), limitado pelo transaction_timeout de 30s.
-- Idempotente: aceita reaplicar sobre o DEPOIS (wrapper ja no md5 de DEPOIS; policy que ja tem o Ver do Mural e pulada, sem ALTER, sem LOCK TABLE e sem trava) e sobre um estado misto (so algumas policies trocadas: so essas sao travadas e alteradas).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public.mural_cancelar_troca(uuid)                                                            ANTES 80013ed28517bd5f400d91015fb511b1  DEPOIS 4b089f1abe281370d71924d6be4b9657
--   public.mural_confirmar_resultado_troca(uuid)                                                 ANTES d76509100864bdc5fa2acc47796b16e5  DEPOIS 2012e8c370fa877658f11f53d68cea47
--   public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)                                       ANTES bad18a32841436271b63f4ec08edf1d4  DEPOIS d5599311aae4edff2d619808a59db4c9
--   public.mural_decidir_troca(uuid,boolean,text)                                                ANTES b5e5bb4f387fd40ea547ccad030fa18e  DEPOIS 41ea104766648d92a5058c9809d07221
--   public.mural_excluir_adesivo(uuid)                                                           ANTES 7ba41d4f41567e96011ebb6996d48694  DEPOIS 56612b4875043b3fb27568a835e82562
--   public.mural_excluir_vaga(uuid)                                                              ANTES d97c066596cd5f6e0cc3801e98bb0e03  DEPOIS 9c316b8bb24143f44911cb68f4b3f21d
--   public.mural_limpar_aparencia(uuid,uuid,text,integer)                                        ANTES 716952aec4925e7b7cacc7ec1a90c6c0  DEPOIS 33edeaf324ab125847a9fc92b4aced28
--   public.mural_pedir_troca(uuid,uuid,uuid,text,text)                                           ANTES 4d95079eec4eebb31535c37ef0fb93fb  DEPOIS 25beaf1f03675881ceff2ea64fe3eaa7
--   public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)                             ANTES 5c12cd699ecf4e1128d49886f6567b3c  DEPOIS a667f71c5f574bb04aaf464f49ac00d8
--   public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)                ANTES 7365d2ee522b8a2f176a0fe4f912f7e9  DEPOIS ea9fc71b57b41f45edcb6f2b070971dd
--   public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)                    ANTES 0527a7e8a6c31bec0df4c6dfa8949ef0  DEPOIS 2b5bbc7644b16ffaaad679424ea5869f
--   public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)               ANTES 8171228415bbb5e37783651e21679a65  DEPOIS 6db64b5072c7714cb13deb7944713cc1
--   public.mural_vaga_concluir(uuid,uuid)                                                        ANTES 525186a0f5e02a0ab814be86f1e34102  DEPOIS f74174a53aea9ed04616069b766c8079
--   public.mural_vaga_virar_card(uuid,uuid)                                                      ANTES fba6f3deefe5c7809183b31cb13acb49  DEPOIS ae98ee11bb4779783a30b4bbed9406e1
--   public.mural_vagas_plano(uuid,uuid)                                                          NAO MUDA  a4d0f6175038f8cd0f4b64d03c23be3e
--   as 6 policies `<tabela>_sel` (qual EXATO, sem o `public.`)                                   ANTES (tenant_id = get_user_tenant_id())  DEPOIS ((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view('criacao_mural'::text) AS user_can_view))
-- ====================================================================================
-- ATENCAO (LIFO): com esta viva, os `_down` das 940000, 950000, 960000, 970000 e 990000 fixam o md5 de wrappers que esta migration troca e RECUSAM (mural_down*: texto inesperado); os da 980000 e da 991000 nao os tocam e rodam. Desfaca ESTA antes.
-- Volta: supabase/rollback/20261231992000_mural_permissao_propria_down.sql (devolve os 14 wrappers ao texto EXATO do 68o e as 6 policies ao `USING (tenant_id = get_user_tenant_id())`; nenhum dado muda; pega as mesmas travas do ALTER POLICY: HORARIO CALMO).
-- Ordem LIFO: SITE primeiro, depois o `_down` DESTA, depois o da 991000 e os demais.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: helpers vivos, os 15 `_core` presentes, `mural_vagas_plano` intacta e cada wrapper no texto do 68o (ANTES) ou ja no desta migration (DEPOIS)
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
  IF to_regprocedure('public.user_can_view(text)') IS NULL OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL OR to_regprocedure('public._exige_modulos(text[])') IS NULL THEN
    RAISE EXCEPTION 'mural_perm: helper de permissao ou de modulo ausente - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT c.sig FROM (VALUES
      ('public._mural_cancelar_troca_core(uuid)'),
      ('public._mural_confirmar_resultado_troca_core(uuid)'),
      ('public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)'),
      ('public._mural_decidir_troca_core(uuid,boolean,text)'),
      ('public._mural_excluir_adesivo_core(uuid,uuid)'),
      ('public._mural_excluir_vaga_core(uuid)'),
      ('public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)'),
      ('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)'),
      ('public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)'),
      ('public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)'),
      ('public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)'),
      ('public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)'),
      ('public._mural_vaga_concluir_core(uuid,uuid)'),
      ('public._mural_vaga_virar_card_core(uuid,uuid)'),
      ('public._mural_vagas_plano_core(uuid,uuid)')
  ) AS c(sig) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'mural_perm: % ausente - aplique antes as migrations do Mural (nada foi mudado)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public.mural_vagas_plano(uuid,uuid)') IS NULL
     OR md5(pg_get_functiondef(to_regprocedure('public.mural_vagas_plano(uuid,uuid)'))) IS DISTINCT FROM 'a4d0f6175038f8cd0f4b64d03c23be3e' THEN
    RAISE EXCEPTION 'mural_perm: public.mural_vagas_plano(uuid,uuid) ausente ou com texto inesperado - outra frente mexeu; confira (nada foi mudado)' USING ERRCODE = 'P0001';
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
      RAISE EXCEPTION 'mural_perm: % ausente - aplique antes as migrations do Mural (nada foi mudado)', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'mural_perm: % com texto inesperado (md5 %) - outra frente mexeu; confira e gere de novo (nada foi mudado)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 6 policies de leitura: cada tabela tem EXATAMENTE a policy `<tabela>_sel` (SELECT, permissiva, para public, sem WITH CHECK), com o `qual` IGUAL ao texto do 68o (so a loja) ou IGUAL ao desta migration (a loja E o Ver do Mural);
  -- outro texto (inclusive um alargado por OR, NOT ou IS NOT FALSE), policy a mais (permissiva ou restritiva) ou policy ausente = recusa. O `qual` e lido sem o `public.` (o texto depende do search_path de quem pergunta).
  -- Cada tabela tambem: sem FORCE ROW LEVEL SECURITY e com o MESMO dono das outras (a leitura por dentro depende de o dono estar fora da RLS).
  FOR r IN SELECT t.tab FROM (VALUES ('mural_vagas'), ('mural_adesivos'), ('mural_referencias'), ('mural_referencias_arranjo'), ('mural_aparencia'), ('mural_pedidos_troca')) AS t(tab) LOOP
    IF to_regclass('public.' || r.tab) IS NULL THEN
      RAISE EXCEPTION 'mural_perm: tabela public.% ausente - aplique antes as migrations do Mural (nada foi mudado)', r.tab USING ERRCODE = 'P0001';
    END IF;
    SELECT count(*)::integer INTO n FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = r.tab;
    IF NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = r.tab AND p.policyname = r.tab || '_sel') THEN
      RAISE EXCEPTION 'mural_perm: policy % ausente - aplique antes as migrations do Mural (nada foi mudado)', r.tab || '_sel' USING ERRCODE = 'P0001';
    END IF;
    IF n <> 1 THEN
      RAISE EXCEPTION 'mural_perm: policy a mais em public.% (% no total; so a %_sel pode existir) - outra frente mexeu; confira (nada foi mudado)', r.tab, n, r.tab USING ERRCODE = 'P0001';
    END IF;
    SELECT replace(coalesce(p.qual, ''), 'public.', '') INTO v FROM pg_policies p
     WHERE p.schemaname = 'public' AND p.tablename = r.tab AND p.policyname = r.tab || '_sel' AND p.cmd = 'SELECT' AND p.permissive = 'PERMISSIVE' AND p.roles = '{public}'::name[] AND p.with_check IS NULL;
    IF v IS NULL OR v NOT IN (v_antes, v_depois) THEN
      RAISE EXCEPTION 'mural_perm: policy % com texto ou formato inesperado (qual %) - outra frente mexeu; confira (nada foi mudado)', r.tab || '_sel', coalesce(v, '(comando, papeis ou WITH CHECK diferentes)') USING ERRCODE = 'P0001';
    END IF;
    SELECT c.relowner, c.relforcerowsecurity INTO v_dono_t, v_forca FROM pg_class c WHERE c.oid = to_regclass('public.' || r.tab);
    IF v_forca THEN
      RAISE EXCEPTION 'mural_perm: FORCE ROW LEVEL SECURITY ligado em public.% - o dono das funcoes DEFINER passaria a ser barrado pela policy nova; confira (nada foi mudado)', r.tab USING ERRCODE = 'P0001';
    END IF;
    IF v_dono IS NULL THEN
      v_dono := v_dono_t;
    ELSIF v_dono_t <> v_dono THEN
      RAISE EXCEPTION 'mural_perm: as 6 tabelas do Mural tem donos diferentes (public.% e de %, as anteriores de %) - a leitura por dentro depende de um dono so, fora da RLS; confira (nada foi mudado)', r.tab, v_dono_t::regrole, v_dono::regrole USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- toda funcao DEFINER que le as 6 tabelas (pelo nome no corpo) e a funcao dos gatilhos do pedido tem o dono das tabelas; outra, a policy nova esconderia as linhas dela
  SELECT string_agg(DISTINCT p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) INTO v
    FROM pg_proc p
   WHERE p.prosecdef AND p.proowner <> v_dono
     AND ((p.pronamespace = 'public'::regnamespace AND p.prosrc ~ 'mural_(vagas|adesivos|referencias|aparencia|pedidos_troca)')
          OR p.oid IN (SELECT t.tgfoid FROM pg_trigger t WHERE NOT t.tgisinternal
                        AND t.tgname IN ('trg_mural_pedido_velho', 'trg_mural_pedido_unico', 'trg_mural_pedido_confirma_anterior', 'trg_mural_aparencia_unica', 'trg_mural_referencias_arranjo_unico')));
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'mural_perm: funcao DEFINER com dono diferente do das 6 tabelas do Mural (%) - a policy nova a esconderia; confira (nada foi mudado)', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) OS 14 WRAPPERS (molde unico: o texto do 68o com o portao novo no lugar da chave antiga)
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
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_mural:mover_lancamento');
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
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_mural:mover_lancamento');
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
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_mural:vagas');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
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
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_mural:aprovar_troca_lancamento');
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
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_mural:adesivos');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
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
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_mural:vagas');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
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
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_mural:aparencia');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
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
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_mural:mover_lancamento');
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
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_mural:adesivos');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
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
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_mural:adesivos');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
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
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_mural:aparencia');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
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
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_mural:referencias');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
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
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_mural');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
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
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_mural:vagas');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  RETURN public._mural_vaga_virar_card_core(_vaga_id, _slot_plano_id);
END
$function$;

-- ======================================================================================================================================
-- 2) POS-CONDICOES
-- ======================================================================================================================================
DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT w.sig, w.depois FROM (VALUES
      ('public.mural_cancelar_troca(uuid)', '4b089f1abe281370d71924d6be4b9657'),
      ('public.mural_confirmar_resultado_troca(uuid)', '2012e8c370fa877658f11f53d68cea47'),
      ('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)', 'd5599311aae4edff2d619808a59db4c9'),
      ('public.mural_decidir_troca(uuid,boolean,text)', '41ea104766648d92a5058c9809d07221'),
      ('public.mural_excluir_adesivo(uuid)', '56612b4875043b3fb27568a835e82562'),
      ('public.mural_excluir_vaga(uuid)', '9c316b8bb24143f44911cb68f4b3f21d'),
      ('public.mural_limpar_aparencia(uuid,uuid,text,integer)', '33edeaf324ab125847a9fc92b4aced28'),
      ('public.mural_pedir_troca(uuid,uuid,uuid,text,text)', '25beaf1f03675881ceff2ea64fe3eaa7'),
      ('public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)', 'a667f71c5f574bb04aaf464f49ac00d8'),
      ('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)', 'ea9fc71b57b41f45edcb6f2b070971dd'),
      ('public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)', '2b5bbc7644b16ffaaad679424ea5869f'),
      ('public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)', '6db64b5072c7714cb13deb7944713cc1'),
      ('public.mural_vaga_concluir(uuid,uuid)', 'f74174a53aea9ed04616069b766c8079'),
      ('public.mural_vaga_virar_card(uuid,uuid)', 'ae98ee11bb4779783a30b4bbed9406e1')
  ) AS w(sig, depois) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'mural_perm_pos: % nao ficou no DEPOIS esperado', r.sig USING ERRCODE = 'P0001';
    END IF;
    -- a ACL nao mudou: o wrapper segue executavel por authenticated e nunca por anon nem por PUBLIC
    IF NOT has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure(r.sig) AND a.grantee = 0) THEN
      RAISE EXCEPTION 'mural_perm_pos: % com EXECUTE fora do padrao (authenticated sim; anon e PUBLIC nao)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- os 15 `_core` seguem sem EXECUTE para PUBLIC, anon e authenticated
  FOR r IN SELECT c.sig FROM (VALUES
      ('public._mural_cancelar_troca_core(uuid)'),
      ('public._mural_confirmar_resultado_troca_core(uuid)'),
      ('public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)'),
      ('public._mural_decidir_troca_core(uuid,boolean,text)'),
      ('public._mural_excluir_adesivo_core(uuid,uuid)'),
      ('public._mural_excluir_vaga_core(uuid)'),
      ('public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)'),
      ('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)'),
      ('public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)'),
      ('public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)'),
      ('public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)'),
      ('public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)'),
      ('public._mural_vaga_concluir_core(uuid,uuid)'),
      ('public._mural_vaga_virar_card_core(uuid,uuid)'),
      ('public._mural_vagas_plano_core(uuid,uuid)')
  ) AS c(sig) LOOP
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure(r.sig) AND a.grantee = 0) THEN
      RAISE EXCEPTION 'mural_perm_pos: % com EXECUTE para PUBLIC, anon ou authenticated', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF md5(pg_get_functiondef(to_regprocedure('public.mural_vagas_plano(uuid,uuid)'))) IS DISTINCT FROM 'a4d0f6175038f8cd0f4b64d03c23be3e' THEN
    RAISE EXCEPTION 'mural_perm_pos: public.mural_vagas_plano(uuid,uuid) mudou' USING ERRCODE = 'P0001';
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
  -- a) quais policies ainda estao no `qual` do 68o: so essas precisam de ALTER (e de trava)
  FOR r IN SELECT t.tab FROM (VALUES ('mural_vagas'), ('mural_adesivos'), ('mural_referencias'), ('mural_referencias_arranjo'), ('mural_aparencia'), ('mural_pedidos_troca')) AS t(tab) LOOP
    SELECT replace(coalesce(p.qual, ''), 'public.', '') INTO v FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = r.tab AND p.policyname = r.tab || '_sel';
    IF v IS NOT DISTINCT FROM v_antes THEN
      v_pend := coalesce(v_pend || ', ', '') || format('public.%I', r.tab);
    END IF;
  END LOOP;
  -- b) a espera pelas tabelas do Mural acontece ANTES do 1o ALTER: o hook so prende auth/storage/realtime nele, entao uma tabela ocupada faz a ida desistir (55P03) sem ter travado o login.
  --    Sem policy a trocar (reaplicar sobre o DEPOIS) nada e pedido e nenhuma trava e pega.
  IF v_pend IS NOT NULL THEN
    SET LOCAL lock_timeout = '1s';
    EXECUTE format('LOCK TABLE %s IN ACCESS EXCLUSIVE MODE', v_pend);
  END IF;
  -- c) o ALTER, so onde o `qual` e o do 68o; qualquer outro texto que nao seja o da ida e recusado aqui tambem (a guarda ja o barrou)
  FOR r IN SELECT t.tab FROM (VALUES ('mural_vagas'), ('mural_adesivos'), ('mural_referencias'), ('mural_referencias_arranjo'), ('mural_aparencia'), ('mural_pedidos_troca')) AS t(tab) LOOP
    SELECT replace(coalesce(p.qual, ''), 'public.', '') INTO v FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = r.tab AND p.policyname = r.tab || '_sel';
    IF v IS NOT DISTINCT FROM v_antes THEN
      EXECUTE format('ALTER POLICY %I ON public.%I USING (tenant_id = get_user_tenant_id() AND (SELECT public.user_can_view(''criacao_mural'')))', r.tab || '_sel', r.tab);
    ELSIF v IS DISTINCT FROM v_depois THEN
      RAISE EXCEPTION 'mural_perm_pos: policy % com texto inesperado antes do ALTER (qual %) - nada foi mudado', r.tab || '_sel', coalesce(v, '(ausente)') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- d) pos-condicao: 1 policy por tabela, SELECT, permissiva, para public, sem WITH CHECK, com o `qual` IGUAL ao da ida (a loja E o Ver do Mural, lido sem o `public.`); RLS ligada; nenhuma policy a mais
  FOR r IN SELECT t.tab FROM (VALUES ('mural_vagas'), ('mural_adesivos'), ('mural_referencias'), ('mural_referencias_arranjo'), ('mural_aparencia'), ('mural_pedidos_troca')) AS t(tab) LOOP
    SELECT count(*)::integer INTO n FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = r.tab;
    IF n <> 1 THEN
      RAISE EXCEPTION 'mural_perm_pos: policy: public.% ficou com % policies (esperado 1)', r.tab, n USING ERRCODE = 'P0001';
    END IF;
    SELECT replace(coalesce(p.qual, ''), 'public.', '') INTO v FROM pg_policies p
     WHERE p.schemaname = 'public' AND p.tablename = r.tab AND p.policyname = r.tab || '_sel' AND p.cmd = 'SELECT' AND p.permissive = 'PERMISSIVE' AND p.roles = '{public}'::name[] AND p.with_check IS NULL;
    IF v IS DISTINCT FROM v_depois THEN
      RAISE EXCEPTION 'mural_perm_pos: policy % nao ficou com a loja e o Ver do Mural (texto exato)', r.tab || '_sel' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.tab) AND c.relrowsecurity) THEN
      RAISE EXCEPTION 'mural_perm_pos: policy: RLS desligada em public.%', r.tab USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pol$;

COMMIT;
