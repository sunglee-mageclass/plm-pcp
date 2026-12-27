-- Seguranca do Deploy E, parte (b) - Tarefa 9 (999805): PRESENCA AO VIVO PRIVADA POR LOJA + NOME VINDO DO BANCO.
--
-- O FURO (L2, 27/dez, medido na copia local): nenhum canal de Realtime do sistema e privado. Quem tem so a chave publica do site (sem login) ENTRA em qualquer canal cujo nome conheca,
--   ve nome + id de quem esta la e escreve presenca/foco FALSOS; um dos canais (`admin-identidade`) tem nome fixo e publico. O canal PRIVADO sem policy e negado para todos (o Authorization funciona na versao local).
--
-- O QUE ESTA MIGRATION FAZ (nada visivel para quem usa; se der errado, os aneis/setas somem e nenhum dado se perde, porque presenca nao grava nada):
--   1) 2 policies em `realtime.messages`, `TO authenticated` (nada para `anon`): `segb_canal_loja_sel` (FOR SELECT USING) e `segb_canal_loja_ins` (FOR INSERT WITH CHECK), com o MESMO predicado. O topico do canal privado
--      passa a ser `t:<loja>:<canal>` (montado num lugar so pela Tarefa 10): le/escreve quem e da loja do topico (loja ATIVA: a sentinela nil de loja inativa nunca casa) e o super admin em qualquer loja;
--      `t:global:<canal>` so casa para o super admin (canal da Identidade). Sem o prefixo `t`, ou sem o 3o pedaco (canal), ou com `T` maiusculo, ou sem topico: ninguem le (fail-closed).
--      Sem filtro por `extension` (a prova P5b da Tarefa 11 decide se algum dia entra).
--      DESVIO DO TEXTO DO PLANO, so para ESTREITAR: o predicado do plano casaria o topico `t:<loja>` (sem canal), porque o 2o pedaco e a loja; o Passo 2 da propria tarefa exige que esse topico NAO seja lido.
--      A condicao `split_part(realtime.topic(), ':', 3) <> ''` fecha isso; todo topico que a Tarefa 10 monta tem canal.
--   2) `colab_nomes(uuid[])` (wrapper, EXECUTE `authenticated`) + `_colab_nomes_core(uuid[])` (EXECUTE revogado de PUBLIC, anon e authenticated): o NOME exibido na presenca vem daqui, pelo id, nunca do payload.
--      Login obrigatorio (42501 `nao_autenticado: login`); no maximo 200 ids (P0001 `colab_nomes_ids_demais`); devolve `left(nome, 80)` so de (a) usuario da loja de quem chama (loja ativa), (b) qualquer super admin,
--      (c) qualquer um, se quem chama e super admin. Id desconhecido, nome em branco e nome com "@" (e-mail gravado como nome) NAO voltam (a tela mostra "Alguem"). Nunca devolve e-mail.
--
-- GUARDA: se `realtime.messages` ja tiver policy que NAO e uma das 2 (alguem criou a mao, ou outra frente), recusa com `segb805_policy_desconhecida` e nada muda. Policy minha com texto diferente e refeita (DROP + CREATE).
-- DEPENDENCIAS (so leitura): `realtime.messages` com RLS ligada e `realtime.topic()`; `public.is_super_admin()`, `public.get_user_tenant_id()`, `public.users`, `public.user_roles`. NAO muda nenhuma funcao existente.
-- IMPACTO CRUZADO: nenhuma tabela de negocio, nenhum gatilho, nenhuma RPC existente. O site ANTIGO usa canais publicos (nao passam por `realtime.messages`): continua igual ate a Tarefa 10 entrar no site novo.
--   Enquanto "Allow public access" do Realtime estiver ligado no painel, canal publico com o nome antigo continua possivel (nao ha mais ninguem la com o site novo); fechar a opcao e decisao do dono, depois da prova P8 da Tarefa 11.
-- RESIDUO ACEITO: colega da MESMA loja pode usar o id de outro colega na chave de presenca (o Realtime nao amarra a chave ao login); o NOME mostrado vem do banco pelo id, mas o id da chave e escolhido pelo cliente.
-- TRAVAS (medidas na copia, diferenca de pg_locks em transacao revertida): as 2 funcoes so mexem no catalogo (nenhuma trava de tabela). O CREATE POLICY em `realtime.messages` dispara o hook do Supabase = ACCESS EXCLUSIVE em
--   `realtime.messages` E em 16 tabelas de `auth` (login/sessao esperam) ATE O COMMIT: por isso as policies sao o ULTIMO bloco antes do COMMIT, a ida pede `realtime.messages` primeiro (LOCK TABLE, lock_timeout de 1s, antes de
--   prender o login) e so toca nelas se faltar alguma (reaplicar sobre o estado pronto nao pede trava nenhuma). HORARIO CALMO; 55P03 ou 40P01 = nada mudou, rodar o arquivo de novo.
-- DEPLOY: banco ANTES do site (a policy nao afeta os canais publicos do site antigo; o site novo passa a usar os privados). Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
-- Volta (ordem LIFO: SITE primeiro): supabase/rollback/20261231999805_seg_b_presenca_privada_down.sql (apaga as 2 policies; as funcoes ficam, inertes) e, so se o dono quiser limpar,
--   supabase/rollback/20261231999805_seg_b_presenca_privada_down_drop.sql (apaga as 2 funcoes; exige SET app.confirmo_apagar_seg_b='sim' na SESSAO e recusa enquanto outra funcao de public citar `colab_nomes`).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: o Realtime existe e nenhuma policy estranha mora em realtime.messages (nada foi mudado se recusar)
DO $guarda$
DECLARE
  v_estranhas text;
BEGIN
  IF to_regclass('realtime.messages') IS NULL THEN
    RAISE EXCEPTION 'segb805_sem_realtime_messages: a tabela realtime.messages nao existe' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'realtime.messages'::regclass AND c.relrowsecurity) THEN
    RAISE EXCEPTION 'segb805_rls_desligada: realtime.messages sem row level security' USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.policyname, ', ' ORDER BY p.policyname) INTO v_estranhas
    FROM pg_policies p
   WHERE p.schemaname = 'realtime' AND p.tablename = 'messages'
     AND p.policyname NOT IN ('segb_canal_loja_sel', 'segb_canal_loja_ins');
  IF v_estranhas IS NOT NULL THEN
    RAISE EXCEPTION 'segb805_policy_desconhecida: realtime.messages ja tem policy que nao e desta migration (%) - nada foi mudado', v_estranhas USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) O nome da presenca pelo banco (so catalogo: nenhuma trava de tabela)

-- _colab_nomes_core: a regra de quem ve o nome de quem. DEFINER para ler `users` por cima da RLS (a regra de visibilidade e a escrita aqui); EXECUTE revogado.
CREATE OR REPLACE FUNCTION public._colab_nomes_core(_user_ids uuid[])
 RETURNS TABLE(user_id uuid, nome text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_super boolean;
  v_loja uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado: login' USING ERRCODE = '42501';
  END IF;
  IF cardinality(_user_ids) > 200 THEN
    RAISE EXCEPTION 'colab_nomes_ids_demais: no maximo 200 ids por chamada' USING ERRCODE = 'P0001';
  END IF;
  v_super := public.is_super_admin();
  v_loja := public.get_user_tenant_id();
  RETURN QUERY
  SELECT u.id, left(u.nome, 80)::text
    FROM public.users u
   WHERE u.id = ANY (_user_ids)
     AND btrim(u.nome) <> ''
     AND position('@' IN u.nome) = 0
     AND ( v_super
           OR ( v_loja <> '00000000-0000-0000-0000-000000000000'::uuid AND u.tenant_id = v_loja )
           OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = u.id AND ur.role = 'super_admin') )
   ORDER BY u.id;
END
$function$;

-- colab_nomes: o que a tela chama. Login primeiro, depois o nucleo.
CREATE OR REPLACE FUNCTION public.colab_nomes(_user_ids uuid[])
 RETURNS TABLE(user_id uuid, nome text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado: login' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT n.user_id, n.nome FROM public._colab_nomes_core(_user_ids) n;
END
$function$;

REVOKE EXECUTE ON FUNCTION public._colab_nomes_core(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.colab_nomes(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.colab_nomes(uuid[]) TO authenticated;

-- pos-condicao das funcoes: o nucleo nao e executavel por ninguem de fora; o wrapper so por authenticated (e o dono)
DO $pos$
BEGIN
  IF has_function_privilege('anon', 'public._colab_nomes_core(uuid[])', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._colab_nomes_core(uuid[])', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 WHERE p.oid = 'public._colab_nomes_core(uuid[])'::regprocedure AND a.grantee = 0) THEN
    RAISE EXCEPTION 'segb805_pos: _colab_nomes_core executavel por PUBLIC, anon ou authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.colab_nomes(uuid[])', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.colab_nomes(uuid[])', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 WHERE p.oid = 'public.colab_nomes(uuid[])'::regprocedure AND a.grantee = 0) THEN
    RAISE EXCEPTION 'segb805_pos: colab_nomes com EXECUTE errado (anon/PUBLIC com acesso ou authenticated sem)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

-- ======================================================================================================================================
-- 2) As 2 policies de canal por loja: ULTIMO bloco antes do COMMIT (o hook prende `auth` ate o COMMIT). So cria/refaz o que falta; pronto = nenhuma trava.
DO $pol$
DECLARE
  -- o texto do predicado como vai no CREATE POLICY, e como o catalogo o devolve (sem o `public.`): a comparacao e por IGUALDADE
  v_pred constant text := $p$split_part(realtime.topic(), ':', 1) = 't'
        AND split_part(realtime.topic(), ':', 3) <> ''
        AND ( public.is_super_admin()
              OR ( split_part(realtime.topic(), ':', 2) = public.get_user_tenant_id()::text
                   AND public.get_user_tenant_id() <> '00000000-0000-0000-0000-000000000000'::uuid ) )$p$;
  v_cat constant text := '((split_part(realtime.topic(), '':''::text, 1) = ''t''::text) AND (split_part(realtime.topic(), '':''::text, 3) <> ''''::text) AND (is_super_admin() OR ((split_part(realtime.topic(), '':''::text, 2) = (get_user_tenant_id())::text) AND (get_user_tenant_id() <> ''00000000-0000-0000-0000-000000000000''::uuid))))';
  r record;
  v_pend text[] := ARRAY[]::text[];
  v_qual text;
  v_chk text;
  v_n integer;
BEGIN
  -- a) quais policies faltam ou estao com outro texto (as que ja estao exatas nao sao tocadas)
  FOR r IN SELECT t.nome, t.cmd FROM (VALUES ('segb_canal_loja_sel', 'SELECT'), ('segb_canal_loja_ins', 'INSERT')) AS t(nome, cmd) LOOP
    SELECT replace(coalesce(p.qual, ''), 'public.', ''), replace(coalesce(p.with_check, ''), 'public.', '') INTO v_qual, v_chk
      FROM pg_policies p
     WHERE p.schemaname = 'realtime' AND p.tablename = 'messages' AND p.policyname = r.nome
       AND p.cmd = r.cmd AND p.permissive = 'PERMISSIVE' AND p.roles = '{authenticated}'::name[];
    IF NOT FOUND
       OR (r.cmd = 'SELECT' AND (v_qual <> v_cat OR v_chk <> ''))
       OR (r.cmd = 'INSERT' AND (v_qual <> '' OR v_chk <> v_cat)) THEN
      v_pend := v_pend || r.nome;
    END IF;
  END LOOP;
  -- b) so se falta algo: a espera por `realtime.messages` acontece ANTES do hook prender o login (ocupada = desiste aqui, 55P03, sem ter travado `auth`)
  IF cardinality(v_pend) > 0 THEN
    SET LOCAL lock_timeout = '1s';
    LOCK TABLE realtime.messages IN ACCESS EXCLUSIVE MODE;
    IF 'segb_canal_loja_sel' = ANY (v_pend) THEN
      EXECUTE 'DROP POLICY IF EXISTS segb_canal_loja_sel ON realtime.messages';
      EXECUTE 'CREATE POLICY segb_canal_loja_sel ON realtime.messages AS PERMISSIVE FOR SELECT TO authenticated USING (' || v_pred || ')';
    END IF;
    IF 'segb_canal_loja_ins' = ANY (v_pend) THEN
      EXECUTE 'DROP POLICY IF EXISTS segb_canal_loja_ins ON realtime.messages';
      EXECUTE 'CREATE POLICY segb_canal_loja_ins ON realtime.messages AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (' || v_pred || ')';
    END IF;
  END IF;
  -- c) pos-condicao: exatamente as 2 policies, cada uma com o comando, o papel e o texto certos; RLS ligada; nada para anon/public
  SELECT count(*)::integer INTO v_n FROM pg_policies p WHERE p.schemaname = 'realtime' AND p.tablename = 'messages';
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'segb805_pos: realtime.messages ficou com % policies (esperado 2)', v_n USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*)::integer INTO v_n FROM pg_policies p
   WHERE p.schemaname = 'realtime' AND p.tablename = 'messages' AND p.permissive = 'PERMISSIVE' AND p.roles = '{authenticated}'::name[]
     AND ( (p.policyname = 'segb_canal_loja_sel' AND p.cmd = 'SELECT' AND replace(coalesce(p.qual, ''), 'public.', '') = v_cat AND p.with_check IS NULL)
        OR (p.policyname = 'segb_canal_loja_ins' AND p.cmd = 'INSERT' AND p.qual IS NULL AND replace(coalesce(p.with_check, ''), 'public.', '') = v_cat) );
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'segb805_pos: as 2 policies nao ficaram com o comando, o papel e o texto do predicado' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'realtime.messages'::regclass AND c.relrowsecurity) THEN
    RAISE EXCEPTION 'segb805_pos: realtime.messages ficou sem row level security' USING ERRCODE = 'P0001';
  END IF;
END
$pol$;

COMMIT;
