-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 3B do plano: a TRAVA no Produto Acabado, no Produto Importado e na grade do produto comprado. Tudo vale so para a loja com a regra ligada (lista do super admin + coluna
-- escolhida: a mesma conta da funcao que diz se a regra esta ativa); sem isso, a unica mudanca visivel e UMA chamada extra que devolve '{}'. Nao cria nada: so REDEFINE 5 RPCs que o navegador chama (o conferente vem da 995000; aqui so recebe 1 ajuste, ver o item REDEFINE TAMBEM).
-- O QUE FAZ: cada uma das 5 ganha as mesmas duas linhas do Salvar do Sheet - a foto de ANTES do card ligado ao produto (_obrig_antes) e a conferencia DEPOIS do _core (_obrig_depois) - e o produto passa a ser travado antes da foto:
--   salvar_produto_acabado (3 e 4 argumentos), salvar_produto_importado (4 e 5), salvar_grade_revenda (1).
--   * O id do card e o modelo_id do produto _id; produto novo (_id nulo) ou sem card = lista vazia, nada a conferir. So entra o card do produto DESTA loja (o mesmo filtro que o _core usa), para o conferente nunca travar nem
--     fotografar card de outra loja. Na grade da revenda vale o mesmo filtro do _core (a loja de quem chama, ou quem administra todas).
--   * ORDEM DAS TRAVAS: produto -> card, a mesma do _core (que trava o produto e so depois grava o card). O wrapper trava o produto (FOR UPDATE) ANTES de _obrig_antes, que trava o card; o _core repete a trava do produto (a mesma
--     linha, na mesma transacao: nao espera por ninguem). A conferencia vem DEPOIS do _core, na mesma transacao: a recusa desfaz a chamada inteira.
--   * O que o servidor copia do produto para o card (o _core) e do card para o produto (o gatilho da categoria) nao conta como "outra mudanca": no Acabado, nome, categoria, subcategorias 1 e 2 e a linha; no Importado, a linha e o nome
--     (pelo gatilho do nome). O desconto do espelho esta no conferente (_obrig_depois), que ESTA migration redefine (ver abaixo). Colecao no Acabado e Categoria no Importado o produto NAO copia para o card: mudar so isso e mudanca de outro dado.
--   * GRADE DA REVENDA = TRAVA DURA (R2, secao 7.3): _obrig_depois(v_obrig, false). A Lista tipo Excel e o unico chamador desta RPC para card ja existente; ali nenhuma mudanca passa com algum exigido ainda vazio, nem a do proprio
--     exigido. O Salvar do Sheet grava a grade pelo proprio _core e segue a regra 3. SE UM DIA O SHEET VOLTAR A CHAMAR ESTA RPC, a regra 3 tem de voltar por um ARGUMENTO NOVO (nunca por remover o false).
--   * app.kanban_sistema: o conferente (posicoes de ANTES) nao replica o ramo do gate de status que devolve o status gravado quando essa GUC vale auto, config ou restauracao. Nenhuma das 5 roda sob ela: nenhuma funcao do banco as chama
--     (so o navegador, numa transacao propria, onde a GUC e vazia) e a GUC e local da transacao, ligada e desligada so dentro do aplicador do kanban. Conferido no catalogo pelo teste kanban_sistema_vazio.
--   * Os _core NAO mudam: Replicar, criar cards, importar e a Integracao chamam o _core e passam (criar card nao passa pela trava).
-- GUARDAS: cada uma das 5 so entra se o md5 vivo for o ANTES (o texto de 20261101190000, S3d) ou o DEPOIS (esta migration); a 995000 precisa estar aplicada; sobrecarga estranha das 5 recusa.
--   * REDEFINE TAMBEM O CONFERENTE (_obrig_depois, 1 ajuste): na tabela de desconto do espelho, as 4 duplas subcategoria 1 e 2 (produto) <- categoria principal (card) so descontam quando o valor NOVO da subcategoria
--     e nulo. Motivo (nota da revisao da Task 3, provada pelo teste pa_sub_ja_no_card_com_categoria_recusa): o gatilho card -> produto so GRAVA nulo na subcategoria do produto quando a categoria do card muda
--     (limpa a sub orfa); uma subcategoria NOVA e uma mudanca de dado de verdade e nao pode ser escondida so porque a categoria mudou junto. As outras 8 duplas ficam como estavam. Mesmo texto da 995000 fora essa
--     coluna e esse filtro (diff-validado; ACL igual). O _down devolve o texto da 995000. Aplicar a 995000 DE NOVO por cima desta recusa de proposito (obrig995_fn): desfaca esta antes (LIFO).
-- DEPENDE DE: 995000 (os dois helpers) e de 20261101190000 (o texto de antes). Nenhuma trava de tabela (so CREATE OR REPLACE): qualquer horario.
-- DEPLOY: banco ANTES do site; ordem da frente: 993000 -> 994000 -> 995000 -> 995500 -> ... SITE. As seguintes CITAM estas funcoes: nao desfazer sem desfazer antes as seguintes (LIFO).
-- VOLTA: supabase/rollback/20261231995500_obrig_trava_pa_pi_down.sql (devolve as 5 ao texto de ANTES, md5 da S3d; nao ha _down_drop porque nada novo e criado). Ela tem de sair ANTES do _down_drop da 995000: enquanto estas citarem os helpers
--   a 995000 nao os apaga.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public.salvar_produto_acabado(uuid,jsonb,jsonb)
--       ANTES  b5c221a6ed46d43da732e411d523dd98
--       DEPOIS 7bcc5588010aa5a69381125e1a702f47
--   public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)
--       ANTES  0c49981e9b459662cc2c6eda97de66d1
--       DEPOIS d7ddc947bf1b6f5dac71047e9c6ac1a1
--   public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)
--       ANTES  6fa4c5eeb72d6464d4b89a4027613c63
--       DEPOIS 75c7c3692f3c5cc2a9401532d37c952b
--   public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)
--       ANTES  22232a0b47eb0a23e3b464029fc84bbe
--       DEPOIS 4508a20893864993bbb40b9d6765b3f6
--   public.salvar_grade_revenda(uuid,jsonb,integer)
--       ANTES  c994305f2f9b4045a7631f4835f75602
--       DEPOIS 2172a08c7047499bee90e50db9a7bb9b
--   public._obrig_depois(jsonb,boolean)
--       ANTES  c9a772b14cc1e7cebc816eefc276cfe7 (texto de 20261231995000)
--       DEPOIS baabe990ac6edee0740b6297526dae42
-- =============================================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  IF to_regprocedure('public._obrig_antes(uuid[])') IS NULL OR to_regprocedure('public._obrig_depois(jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'obrig9955_dep: a 20261231995000_obrig_trava_rpcs precisa estar aplicada antes (o conferente nao existe)' USING ERRCODE = 'P0001';
  END IF;
  -- uma assinatura so por nome, salvo as duas versoes de cada produto
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'salvar_produto_acabado') <> 2
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'salvar_produto_importado') <> 2
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'salvar_grade_revenda') <> 1 THEN
    RAISE EXCEPTION 'obrig9955_fn: as 5 RPCs nao existem exatamente com as assinaturas esperadas (ou ha sobrecarga estranha)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public.salvar_produto_acabado(uuid,jsonb,jsonb)', 'b5c221a6ed46d43da732e411d523dd98', '7bcc5588010aa5a69381125e1a702f47'),
      ('public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)', '0c49981e9b459662cc2c6eda97de66d1', 'd7ddc947bf1b6f5dac71047e9c6ac1a1'),
      ('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)', '6fa4c5eeb72d6464d4b89a4027613c63', '75c7c3692f3c5cc2a9401532d37c952b'),
      ('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)', '22232a0b47eb0a23e3b464029fc84bbe', '4508a20893864993bbb40b9d6765b3f6'),
      ('public.salvar_grade_revenda(uuid,jsonb,integer)', 'c994305f2f9b4045a7631f4835f75602', '2172a08c7047499bee90e50db9a7bb9b')
    ) AS x(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig9955_fn: % com texto inesperado (md5 %) - outra mudanca por cima; gere de novo a partir do texto vivo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  v := md5(pg_get_functiondef(to_regprocedure('public._obrig_depois(jsonb,boolean)')));
  IF v IS DISTINCT FROM 'c9a772b14cc1e7cebc816eefc276cfe7' AND v IS DISTINCT FROM 'baabe990ac6edee0740b6297526dae42' THEN
    RAISE EXCEPTION 'obrig9955_fn: _obrig_depois com texto inesperado (md5 %) - outra mudanca por cima; gere de novo', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- public.salvar_produto_acabado(uuid,jsonb,jsonb)
CREATE OR REPLACE FUNCTION public.salvar_produto_acabado(_id uuid, _dados jsonb, _variantes jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_obrig jsonb;
  v_ret uuid;
begin
  if not public.tenant_module_enabled('produto_acabado') then
    raise exception 'Módulo Produto Acabado não habilitado para esta loja' using errcode = '42501';
  end if;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_acabado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_acabado', 'criacao_planejamento');
  -- [obrig 3B] campos obrigatorios: o produto e travado ANTES do card (a ordem do _core: produto -> card); a foto de antes e so do card ligado ao produto DESTA loja
  PERFORM 1 FROM public.produtos_acabados WHERE id = _id AND tenant_id = public.get_user_tenant_id() FOR UPDATE;
  v_obrig := public._obrig_antes(ARRAY(SELECT p.modelo_id FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id() AND p.modelo_id IS NOT NULL));
  v_ret := public._salvar_produto_acabado_core(_id, _dados, _variantes);
  PERFORM public._obrig_depois(v_obrig);
  return v_ret;
end;
$function$;

-- public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)
CREATE OR REPLACE FUNCTION public.salvar_produto_acabado(_id uuid, _dados jsonb, _variantes jsonb, _rev_base integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_rev int; v_obrig jsonb; v_ret uuid;
BEGIN
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'Módulo Produto Acabado não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_acabado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_acabado', 'criacao_planejamento');
  -- trava otimista (Fase 3): P0409 se outra pessoa salvou ESTE produto no meio. _rev_base null OU
  -- _id null (criação) = bypass. Bloqueia a linha p/ serializar com o UPDATE do _core.
  IF _rev_base IS NOT NULL AND _id IS NOT NULL THEN
    v_tenant := public.get_user_tenant_id();
    SELECT rev INTO v_rev FROM public.produtos_acabados
      WHERE id = _id AND tenant_id = v_tenant FOR UPDATE;
    IF v_rev IS DISTINCT FROM _rev_base THEN
      RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  -- [obrig 3B] campos obrigatorios: o produto e travado ANTES do card (a ordem do _core: produto -> card); a foto de antes e so do card ligado ao produto DESTA loja
  PERFORM 1 FROM public.produtos_acabados WHERE id = _id AND tenant_id = public.get_user_tenant_id() FOR UPDATE;
  v_obrig := public._obrig_antes(ARRAY(SELECT p.modelo_id FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id() AND p.modelo_id IS NOT NULL));
  v_ret := public._salvar_produto_acabado_core(_id, _dados, _variantes);
  PERFORM public._obrig_depois(v_obrig);
  RETURN v_ret;
END;
$function$;

-- public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)
CREATE OR REPLACE FUNCTION public.salvar_produto_importado(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_obrig jsonb;
  v_ret uuid;
begin
  if not public.tenant_module_enabled('produto_importado') then
    raise exception 'Módulo Produto Importado não está ativo para esta loja.' using errcode = '42501';
  end if;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_importado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_importado', 'criacao_planejamento');
  -- [obrig 3B] campos obrigatorios: o produto e travado ANTES do card (a ordem do _core: produto -> card); a foto de antes e so do card ligado ao produto DESTA loja
  PERFORM 1 FROM public.produtos_importados WHERE id = _id AND tenant_id = public.get_user_tenant_id() FOR UPDATE;
  v_obrig := public._obrig_antes(ARRAY(SELECT p.modelo_id FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id() AND p.modelo_id IS NOT NULL));
  v_ret := public._salvar_produto_importado_core(_id, _dados, _variantes, _etapas);
  PERFORM public._obrig_depois(v_obrig);
  return v_ret;
end $function$;

-- public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)
CREATE OR REPLACE FUNCTION public.salvar_produto_importado(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb, _rev_base integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_rev int; v_obrig jsonb; v_ret uuid;
BEGIN
  IF NOT public.tenant_module_enabled('produto_importado') THEN
    RAISE EXCEPTION 'Módulo Produto Importado não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_importado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_importado', 'criacao_planejamento');
  IF _rev_base IS NOT NULL AND _id IS NOT NULL THEN
    v_tenant := public.get_user_tenant_id();
    SELECT rev INTO v_rev FROM public.produtos_importados
      WHERE id = _id AND tenant_id = v_tenant FOR UPDATE;
    IF v_rev IS DISTINCT FROM _rev_base THEN
      RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  -- [obrig 3B] campos obrigatorios: o produto e travado ANTES do card (a ordem do _core: produto -> card); a foto de antes e so do card ligado ao produto DESTA loja
  PERFORM 1 FROM public.produtos_importados WHERE id = _id AND tenant_id = public.get_user_tenant_id() FOR UPDATE;
  v_obrig := public._obrig_antes(ARRAY(SELECT p.modelo_id FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id() AND p.modelo_id IS NOT NULL));
  v_ret := public._salvar_produto_importado_core(_id, _dados, _variantes, _etapas);
  PERFORM public._obrig_depois(v_obrig);
  RETURN v_ret;
END;
$function$;

-- public.salvar_grade_revenda(uuid,jsonb,integer)
CREATE OR REPLACE FUNCTION public.salvar_grade_revenda(_modelo_id uuid, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_obrig jsonb;
BEGIN
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'Módulo Produto Acabado (Revenda) não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_planejamento OU criacao_desenvolvimento.
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  -- [obrig 3B] campos obrigatorios: a gravacao da Lista tipo Excel e TRAVA DURA (o segundo argumento false: nenhuma mudanca passa com algum exigido ainda vazio, nem a do proprio exigido);
  -- o Salvar do Sheet grava a grade pelo proprio _core e segue a regra 3. A foto de antes e so do card DESTA loja (ou de quem administra todas, como o _core)
  v_obrig := public._obrig_antes(ARRAY(SELECT m.id FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())));
  PERFORM public._salvar_grade_revenda_core(_modelo_id, _grades, _rev_base);
  PERFORM public._obrig_depois(v_obrig, false);
END
$function$;

-- public._obrig_depois(jsonb,boolean)
CREATE OR REPLACE FUNCTION public._obrig_depois(_antes jsonb, _regra3 boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ex     jsonb;
  v_t      uuid;
  v_ids    uuid[];
  v_id     uuid;
  v_cond   jsonb;
  v_ant    jsonb;
  v_agora  jsonb;
  v_mud    text[];
  v_unid   text[];
  v_faltam text[];
  v_faltas jsonb := '{}'::jsonb;
BEGIN
  IF _antes IS NULL OR jsonb_typeof(_antes) <> 'object' OR _antes = '{}'::jsonb THEN
    RETURN;
  END IF;
  -- o que cada card tinha de exigido (pela posicao e pelo tipo de ANTES); so quem tem algum exigido precisa de conferencia
  SELECT coalesce(jsonb_object_agg(a.key, to_jsonb(x.ex)), '{}'::jsonb)
    INTO v_ex
    FROM jsonb_each(_antes) a
   CROSS JOIN LATERAL (SELECT public._obrig_exigidos((a.value ->> 't')::uuid, coalesce((a.value ->> 'c')::boolean, false), a.value ->> 'pos') AS ex) x
   WHERE cardinality(x.ex) > 0;
  IF v_ex = '{}'::jsonb THEN
    RETURN;
  END IF;
  -- UMA avaliacao das condicoes por loja
  FOR v_t IN SELECT DISTINCT (a.value ->> 't')::uuid FROM jsonb_each(_antes) a WHERE v_ex ? a.key ORDER BY 1 LOOP
    v_ids := ARRAY(SELECT a.key::uuid FROM jsonb_each(_antes) a WHERE (a.value ->> 't')::uuid = v_t AND v_ex ? a.key ORDER BY a.key);
    v_cond := coalesce(public._avaliar_condicoes_kanban_core(v_t, v_ids), '{}'::jsonb);
    FOREACH v_id IN ARRAY v_ids LOOP
      -- card que ja nao existe (apagado na propria gravacao): nao ha o que julgar
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = v_id);
      v_ant := coalesce(_antes -> v_id::text -> 'r', '{}'::jsonb);
      v_agora := public._obrig_retrato(v_id);
      -- unidades que mudaram: a chave ausente vale como vazio
      v_mud := ARRAY(
        SELECT k.key
          FROM (SELECT jsonb_object_keys(v_ant) AS key UNION SELECT jsonb_object_keys(v_agora)) k
         WHERE coalesce(v_ant -> k.key, 'null'::jsonb) IS DISTINCT FROM coalesce(v_agora -> k.key, 'null'::jsonb)
         ORDER BY k.key);
      -- espelho do card para o produto comprado: o que o servidor copia sozinho para o produto nao e outra mudanca quando a coluna do card que o origina mudou na mesma chamada
      -- (a categoria leva o grupo, a categoria e as subcategorias que deixam de caber nela; cada subcategoria leva a propria). Mudar so o produto segue valendo como outra mudanca.
      -- A subcategoria que acompanha a CATEGORIA do card so e do servidor quando ele a LIMPA (valor novo vazio): uma subcategoria nova no produto, mesmo junto da categoria, e mudanca da pessoa.
      v_unid := ARRAY(
        SELECT x.k
          FROM unnest(v_mud) AS x(k)
         WHERE NOT EXISTS (
                 SELECT 1
                   FROM (VALUES
                          ('pa:grupo_id', 'col:categoria_principal_id', false), ('pi:grupo_id', 'col:categoria_principal_id', false),
                          ('pa:categoria_id', 'col:categoria_principal_id', false), ('pi:categoria_id', 'col:categoria_principal_id', false),
                          ('pa:subcategoria1_id', 'col:categoria_principal_id', true), ('pa:subcategoria1_id', 'col:subcategoria1_id', false),
                          ('pi:subcategoria1_id', 'col:categoria_principal_id', true), ('pi:subcategoria1_id', 'col:subcategoria1_id', false),
                          ('pa:subcategoria2_id', 'col:categoria_principal_id', true), ('pa:subcategoria2_id', 'col:subcategoria2_id', false),
                          ('pi:subcategoria2_id', 'col:categoria_principal_id', true), ('pi:subcategoria2_id', 'col:subcategoria2_id', false)
                        ) AS e(produto, card, so_nulo)
                  WHERE e.produto = x.k AND e.card = ANY (v_mud)
                    AND (NOT e.so_nulo OR coalesce(v_agora -> x.k, 'null'::jsonb) = 'null'::jsonb))
         ORDER BY x.k);
      -- card fora da resposta do avaliador = condicoes todas falsas (nunca passa sem conferir)
      v_faltam := public._obrig_veredito(ARRAY(SELECT jsonb_array_elements_text(v_ex -> v_id::text)), coalesce(v_cond -> v_id::text, '{}'::jsonb), v_unid, coalesce(_regra3, false));
      IF cardinality(v_faltam) > 0 THEN
        v_faltas := v_faltas || jsonb_build_object(v_id::text, to_jsonb(v_faltam));
      END IF;
    END LOOP;
  END LOOP;
  IF v_faltas <> '{}'::jsonb THEN
    PERFORM public._obrig_recusar(v_faltas);
  END IF;
END
$function$;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.depois FROM (VALUES
      ('public.salvar_produto_acabado(uuid,jsonb,jsonb)', 'b5c221a6ed46d43da732e411d523dd98', '7bcc5588010aa5a69381125e1a702f47'),
      ('public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)', '0c49981e9b459662cc2c6eda97de66d1', 'd7ddc947bf1b6f5dac71047e9c6ac1a1'),
      ('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)', '6fa4c5eeb72d6464d4b89a4027613c63', '75c7c3692f3c5cc2a9401532d37c952b'),
      ('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)', '22232a0b47eb0a23e3b464029fc84bbe', '4508a20893864993bbb40b9d6765b3f6'),
      ('public.salvar_grade_revenda(uuid,jsonb,integer)', 'c994305f2f9b4045a7631f4835f75602', '2172a08c7047499bee90e50db9a7bb9b')
    ) AS x(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig9955_pos: % nao ficou no texto esperado (md5 %)', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    -- a ACL nao muda (CREATE OR REPLACE): so o navegador autenticado chama
    IF NOT has_function_privilege('authenticated', r.sig, 'EXECUTE') OR has_function_privilege('anon', r.sig, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure(r.sig) AND a.privilege_type = 'EXECUTE' AND a.grantee = 0) THEN
      RAISE EXCEPTION 'obrig9955_pos: a ACL de % mudou', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  v := md5(pg_get_functiondef(to_regprocedure('public._obrig_depois(jsonb,boolean)')));
  IF v IS DISTINCT FROM 'baabe990ac6edee0740b6297526dae42' THEN
    RAISE EXCEPTION 'obrig9955_pos: _obrig_depois nao ficou no texto esperado (md5 %)', v USING ERRCODE = 'P0001';
  END IF;
  -- cada uma cita a foto de antes e a conferencia exatamente uma vez
  IF EXISTS (SELECT 1 FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('salvar_produto_acabado', 'salvar_produto_importado', 'salvar_grade_revenda')
                AND ((length(p.prosrc) - length(replace(p.prosrc, 'public._obrig_antes(', ''))) <> length('public._obrig_antes(')
                  OR (length(p.prosrc) - length(replace(p.prosrc, 'public._obrig_depois(', ''))) <> length('public._obrig_depois('))) THEN
    RAISE EXCEPTION 'obrig9955_pos: o antes e o depois do conferente nao entraram exatamente uma vez em cada RPC' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
