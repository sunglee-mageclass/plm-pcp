-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 10A (BANCO): o preco do PRODUTO ACABADO e o produto gravados NUMA transacao so.
-- POR QUE: no Sheet do Produto Acabado o Salvar chama `salvar_produto_acabado(_id,_dados,_variantes,_rev_base)` (confere o `rev` do PRODUTO e julga os obrigatorios) e DEPOIS grava o preco fixo por outra chamada. Se o preco for um campo exigido, ele precisa
--   estar gravado ANTES do julgamento; grava-lo antes, noutra chamada, sobe o `rev` do produto (SOBE SEMPRE, ate com preco igual) e o Salvar leva um P0409 falso; e, em 2 chamadas, se o lote recusa depois (outro obrigatorio vazio) o preco ja ficou salvo.
--   Aqui o preco entra e o lote roda dentro da MESMA transacao: se o lote recusa, nada fica. (O Produto Importado NAO precisa: o preco ja vai dentro do `_dados` do salvar dele.)
-- O QUE FAZ (2 funcoes NOVAS; nenhuma funcao existente e redefinida):
--   _salvar_produto_acabado_com_preco_core(_id, _dados, _variantes, _rev_base, _preco) uuid   DEFINER, sem EXECUTE para PUBLIC/anon/authenticated (invariante 9). Faz, nesta ordem:
--     1) trava o PRODUTO (FOR UPDATE, so o da loja de quem chama) e depois o CARD ligado a ele, e confere o `rev` do produto (_rev_base NULL = sem conferencia, como no salvar de hoje; diferente = P0409, o mesmo texto do salvar de hoje);
--     2) grava o preco pelos MESMOS `_core` de hoje: markups (se vierem) e depois o preco fixo (a ordem das 2 chamadas de hoje);
--     3) le o `rev` do produto de novo (cada gravacao de preco o sobe; ja estamos sob a trava) e chama `salvar_produto_acabado(_id, _dados, _variantes, rev relido)`; devolve o retorno dele (o id do produto).
--   salvar_produto_acabado_com_preco(_id, _dados, _variantes, _rev_base, _preco jsonb DEFAULT NULL) uuid   WRAPPER, EXECUTE so para authenticated (e service_role, que ja o tem por padrao). O wrapper faz TUDO que e so de argumento ou de permissao ANTES de qualquer trava.
--     `_preco` NULL, `{}` ou sem nada a gravar (so `tocar_*` falso e sem markup) = CHAMA `salvar_produto_acabado` e devolve o retorno dele (mesmo efeito, mesmos erros). Com algo a gravar: forma de `_preco`, login, modulo Produto Acabado, pagina
--     (a mesma do salvar de hoje: editar `criacao_produto_acabado` OU `criacao_planejamento`) e os portoes de hoje dos gravadores de preco (`_pode_editar_preco` de varejo OU atacado: nao furavel por admin da loja, so o super admin).
-- FORMA DE `_preco` (objeto; chave AUSENTE = nao mexe; JSON null = esvazia o valor): markup_atacado, markup_varejo, tocar_atacado, preco_atacado_fixo, tocar_varejo, preco_varejo_fixo.
--   O valor so vale com o `tocar_*` do canal em true (como no gravador de hoje) e `tocar_* = true` EXIGE a chave do valor (esvaziar = chave presente com null; chave ausente = P0001 'preco_invalido: ...', nunca apaga em silencio).
--   Chave desconhecida, nao-objeto ou tipo errado = P0001 'preco_invalido: ...'. Markup so de um canal: o outro canal mantem o valor que tem (o `_core` de markup regrava os dois).
--   Produto NOVO (`_id` NULL) com algo a gravar = P0001 'preco_invalido: produto novo ...' (ainda nao ha produto para receber o preco; quem cria segue com 2 chamadas). Produto que nao e da loja de quem chama (ou nao existe) = P0002 'nao_encontrado: produto',
--   o mesmo erro com o `rev` certo ou errado (o `rev` nunca vira oraculo).
-- CONTRATO COM A TELA (ordem INVERTIDA em relacao a hoje: o preco entra ANTES do lote, e o lote GRAVA os dois markups de `_dados`, ausente = NULL, e markup nao-nulo LIMPA o preco fixo do canal): por isso o banco RECUSA, com 'preco_invalido: ...',
--   (a) canal com preco fixo NAO-nulo em `_preco` e `_dados.markup_<canal>` NAO-nulo (o lote apagaria o preco que a pessoa digitou; a tela de hoje manda o markup do servidor nesse caso, porque la o lote vinha primeiro: tem de mandar NULL); e
--   (b) canal com `_preco.markup_<canal>` NAO-nulo (e sem preco fixo nao-nulo no mesmo canal) e `_dados.markup_<canal>` DIFERENTE (o lote desfaria o markup). Fixo e markup do MESMO canal dentro de `_preco`: o fixo vence (como as 2 chamadas de hoje) e `_dados.markup_<canal>` tem de ser NULL.
-- ORDEM DE TRAVAS (o que resulta): linha do produto -> linha do card ligado a ele. E a ordem do `salvar_produto_acabado` e do `_core` dele (produto -> card), sem trava advisory. `salvar_card_planejamento`, `salvar_card_comprado_com_preco` (998900) e `integracao_salvar` pegam
--   card -> produto: com 2 conexoes em ordem oposta o PostgreSQL desfaz UMA delas com 40P01 (deadlock detectado), nunca trava as duas (teste obrig-preco-produto-acabado-corrida). Ruling de 'progress.md' ja aceita a convivencia dos 2 sentidos.
-- AUDITORIA: nao ha log novo. O preco grava pelos mesmos `_core` e o lote pelo mesmo `salvar_produto_acabado` (o gatilho de linha do produto e do card registra o AUTOR pelo login); a Task 10A so junta as gravacoes numa transacao.
-- LACUNA CONHECIDA (herdada, nao fechada aqui): esvaziar um preco EXIGIDO por `_preco` (tocar = true, valor null) passa se nao ha outra mudanca no mesmo Salvar, porque a foto de antes do lote ja sai depois do preco. E a mesma lacuna dos
--   gravadores de hoje e do `_preco` do card (998900); estacionada para a revisao de seguranca; a tela NAO barra (regra 12: a previa nunca recusa o que o banco aceita); fica para a revisao de seguranca.
-- GUARDAS: as funcoes que a nova chama (o salvar de 4 argumentos, os 2 `_core` de preco, `_pode_editar_preco`, `tenant_module_enabled`, `_seg_exige_pagina`) tem de existir; as 2 novas, se ja existem, tem de estar no texto DEPOIS (md5 abaixo);
--   uma assinatura so por nome; POS-CONDICAO: os md5 das 6 funcoes que ela chama NAO mudaram nesta migration (comparados com os lidos na guarda, nao com um literal: comentario diferente entre copia local e producao nao recusa), as 2 novas no texto DEPOIS e os GRANTs certos.
-- DEPENDE DE: 995500 (o salvar de 4 argumentos com a foto de antes/depois), 20261221130000 (os 2 `_core` de preco da revenda) e 20261211110000 (`_pode_editar_preco`). Nenhuma trava de tabela (so CREATE FUNCTION): qualquer horario.
-- DEPLOY: banco ANTES do site; ordem da frente: ... 998800 -> 998900 -> 999000 -> SITE. Nada chama a funcao nova antes do site novo (a tela de hoje segue nos gravadores antigos).
-- VOLTA: supabase/rollback/20261231999000_obrig_preco_produto_acabado_down_drop.sql (so DROP das 2 funcoes novas; recusa enquanto outra funcao de public as citar). Nao ha `_down` (nada foi redefinido: o site antigo nao as chama).
--   LIFO: a 999000 sai ANTES da 998900. O `_down` de 20261211100000 recusa enquanto QUALQUER funcao fora da lista dele citar `_pode_editar_preco`; a nova cita (como os 3 gravadores e a 998900).
--   O `_down` de 20261231995500 (devolve o texto do `salvar_produto_acabado` de antes da trava) nao e tocado: a funcao nova so o CHAMA.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (pg_get_functiondef; ANTES = DEPOIS: nenhuma destas e redefinida) ==============================
--   public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)                                                 d7ddc947bf1b6f5dac71047e9c6ac1a1
--   public._salvar_precos_fixo_produto_acabado_core(uuid,boolean,numeric,boolean,numeric)                   01e3a06e4ce7e2ef5a18585ab0639faa
--   public._salvar_markups_produto_acabado_core(uuid,numeric,numeric)                                       11e58e6321a5f6dc196b9560ed0098a1
--   public._pode_editar_preco(text)                                                                         0c813ad6df65bd91609c7117e37bd88e
--   public.tenant_module_enabled(text)                                                                      75cd1040fd45cd61865c73c3bccee552
--   public._seg_exige_pagina(text[])                                                                        ee2e3b2e35c272bb2f44791564d9d285
--   (os wrappers salvar_precos_fixo_produto_acabado f7cd5f6e... e salvar_markups_produto_acabado 64437357... tambem ficam como estao)
--   DEPOIS (as 2 funcoes novas):
--   public._salvar_produto_acabado_com_preco_core(uuid,jsonb,jsonb,integer,jsonb)                           7f998632f702dd5ba276d1ddebe9f245
--   public.salvar_produto_acabado_com_preco(uuid,jsonb,jsonb,integer,jsonb)                                 d0bcb756e2dc3a28a48b7c704bd6ec0a
-- =============================================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  f text;
  v_md5 text := '';
  v_oid oid;
  r record;
BEGIN
  -- (1) as funcoes que a nova chama tem de existir; os md5 delas ficam na memoria da transacao para a pos-condicao
  FOREACH f IN ARRAY ARRAY[
    'public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)',
    'public._salvar_markups_produto_acabado_core(uuid,numeric,numeric)',
    'public._salvar_precos_fixo_produto_acabado_core(uuid,boolean,numeric,boolean,numeric)',
    'public._pode_editar_preco(text)',
    'public.tenant_module_enabled(text)',
    'public._seg_exige_pagina(text[])'
  ] LOOP
    v_oid := to_regprocedure(f);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'obrig9990: % ausente - aplique antes as migrations de que esta depende (995500, 20261221130000, 20261211110000)', f USING ERRCODE = 'P0001';
    END IF;
    v_md5 := v_md5 || md5(pg_get_functiondef(v_oid)) || ',';
  END LOOP;
  PERFORM set_config('app.obrig9990_md5', v_md5, true);
  -- (2) uma assinatura so por nome; se a funcao nova ja existe, tem de ser a desta migration (texto DEPOIS)
  FOR r IN SELECT * FROM (VALUES
      ('_salvar_produto_acabado_com_preco_core', 'public._salvar_produto_acabado_com_preco_core(uuid,jsonb,jsonb,integer,jsonb)', '7f998632f702dd5ba276d1ddebe9f245'),
      ('salvar_produto_acabado_com_preco', 'public.salvar_produto_acabado_com_preco(uuid,jsonb,jsonb,integer,jsonb)', 'd0bcb756e2dc3a28a48b7c704bd6ec0a')
    ) AS t(nome, assinatura, depois) LOOP
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nome) > 1 THEN
      RAISE EXCEPTION 'obrig9990: % tem mais de uma assinatura - outra mudanca por cima', r.nome USING ERRCODE = 'P0001';
    END IF;
    v_oid := to_regprocedure(r.assinatura);
    IF v_oid IS NULL AND EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nome) THEN
      RAISE EXCEPTION 'obrig9990: % existe com outra assinatura - outra mudanca por cima', r.nome USING ERRCODE = 'P0001';
    END IF;
    IF v_oid IS NOT NULL AND md5(pg_get_functiondef(v_oid)) <> r.depois THEN
      RAISE EXCEPTION 'obrig9990: % ja existe com texto diferente do desta migration (md5 %)', r.nome, md5(pg_get_functiondef(v_oid)) USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._salvar_produto_acabado_com_preco_core(
  _id uuid, _dados jsonb, _variantes jsonb, _rev_base integer, _preco jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rev integer;
  v_modelo uuid;
  v_mk_atacado numeric;
  v_mk_varejo numeric;
  v_toca_atacado boolean := coalesce((_preco ->> 'tocar_atacado')::boolean, false);
  v_toca_varejo boolean := coalesce((_preco ->> 'tocar_varejo')::boolean, false);
BEGIN
  -- 1. o produto (so o da loja de quem chama) e depois o card ligado a ele: a ordem do salvar de hoje. A forma de `_preco` e os portoes ja foram conferidos pelo wrapper, antes de qualquer trava.
  SELECT pa.rev, pa.modelo_id, pa.markup_atacado, pa.markup_varejo INTO v_rev, v_modelo, v_mk_atacado, v_mk_varejo
    FROM public.produtos_acabados pa
   WHERE pa.id = _id AND pa.tenant_id = public.get_user_tenant_id()
     FOR UPDATE OF pa;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
  END IF;
  IF v_modelo IS NOT NULL THEN
    PERFORM 1 FROM public.modelos m WHERE m.id = v_modelo AND m.tenant_id = public.get_user_tenant_id() FOR UPDATE;
  END IF;
  -- mesma conferencia e mesma mensagem do salvar de hoje (NULL = sem conferencia)
  IF _rev_base IS NOT NULL AND v_rev IS DISTINCT FROM _rev_base THEN
    RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
  END IF;

  -- 2. o lote que roda DEPOIS grava os 2 markups de `_dados` (ausente = NULL) e markup nao-nulo limpa o fixo do canal: nao deixa o lote desfazer o preco que a pessoa acabou de mandar
  IF v_toca_atacado AND (_preco ->> 'preco_atacado_fixo') IS NOT NULL AND nullif(_dados ->> 'markup_atacado', '') IS NOT NULL THEN
    RAISE EXCEPTION 'preco_invalido: markup_atacado do lote apagaria o preco fixo atacado (mande markup_atacado nulo)' USING ERRCODE = 'P0001';
  END IF;
  IF v_toca_varejo AND (_preco ->> 'preco_varejo_fixo') IS NOT NULL AND nullif(_dados ->> 'markup_varejo', '') IS NOT NULL THEN
    RAISE EXCEPTION 'preco_invalido: markup_varejo do lote apagaria o preco fixo varejo (mande markup_varejo nulo)' USING ERRCODE = 'P0001';
  END IF;
  IF (_preco ->> 'markup_atacado') IS NOT NULL AND NOT (v_toca_atacado AND (_preco ->> 'preco_atacado_fixo') IS NOT NULL)
     AND nullif(_dados ->> 'markup_atacado', '')::numeric IS DISTINCT FROM (_preco ->> 'markup_atacado')::numeric THEN
    RAISE EXCEPTION 'preco_invalido: markup_atacado do lote difere do markup_atacado do preco' USING ERRCODE = 'P0001';
  END IF;
  IF (_preco ->> 'markup_varejo') IS NOT NULL AND NOT (v_toca_varejo AND (_preco ->> 'preco_varejo_fixo') IS NOT NULL)
     AND nullif(_dados ->> 'markup_varejo', '')::numeric IS DISTINCT FROM (_preco ->> 'markup_varejo')::numeric THEN
    RAISE EXCEPTION 'preco_invalido: markup_varejo do lote difere do markup_varejo do preco' USING ERRCODE = 'P0001';
  END IF;

  -- 3. o preco, pelos mesmos gravadores internos de hoje: markups (so as chaves que vieram; o canal sem chave mantem o valor) e depois o preco fixo
  IF _preco ? 'markup_atacado' OR _preco ? 'markup_varejo' THEN
    PERFORM public._salvar_markups_produto_acabado_core(
      _id,
      CASE WHEN _preco ? 'markup_atacado' THEN (_preco ->> 'markup_atacado')::numeric ELSE v_mk_atacado END,
      CASE WHEN _preco ? 'markup_varejo' THEN (_preco ->> 'markup_varejo')::numeric ELSE v_mk_varejo END);
  END IF;
  IF v_toca_atacado OR v_toca_varejo THEN
    PERFORM public._salvar_precos_fixo_produto_acabado_core(
      _id, v_toca_atacado, (_preco ->> 'preco_atacado_fixo')::numeric, v_toca_varejo, (_preco ->> 'preco_varejo_fixo')::numeric);
  END IF;

  -- 4. cada gravacao de preco subiu o `rev` do produto: le de novo (a trava do produto e nossa) e entrega ao salvar, que confere de novo sem risco de conflito falso.
  SELECT pa.rev INTO v_rev FROM public.produtos_acabados pa WHERE pa.id = _id;
  RETURN public.salvar_produto_acabado(_id, _dados, _variantes, v_rev);
END
$function$;

CREATE OR REPLACE FUNCTION public.salvar_produto_acabado_com_preco(
  _id uuid, _dados jsonb, _variantes jsonb, _rev_base integer, _preco jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_chave text;
  v_toca_atacado boolean;
  v_toca_varejo boolean;
BEGIN
  -- 1. forma de `_preco`. Vazio = o salvar de hoje, sem mais nada (mesmos efeitos, mesmos erros).
  _preco := NULLIF(_preco, 'null'::jsonb);
  IF _preco IS NOT NULL AND jsonb_typeof(_preco) <> 'object' THEN
    RAISE EXCEPTION 'preco_invalido: esperado um objeto' USING ERRCODE = 'P0001';
  END IF;
  IF _preco IS NULL OR _preco = '{}'::jsonb THEN
    RETURN public.salvar_produto_acabado(_id, _dados, _variantes, _rev_base);
  END IF;
  FOR v_chave IN SELECT jsonb_object_keys(_preco) LOOP
    IF v_chave NOT IN ('markup_atacado', 'markup_varejo', 'tocar_atacado', 'preco_atacado_fixo', 'tocar_varejo', 'preco_varejo_fixo') THEN
      RAISE EXCEPTION 'preco_invalido: chave desconhecida (%)', left(v_chave, 40) USING ERRCODE = 'P0001';
    END IF;
    IF v_chave LIKE 'tocar\_%' THEN
      IF jsonb_typeof(_preco -> v_chave) NOT IN ('boolean', 'null') THEN
        RAISE EXCEPTION 'preco_invalido: % deve ser verdadeiro ou falso', v_chave USING ERRCODE = 'P0001';
      END IF;
    ELSIF jsonb_typeof(_preco -> v_chave) NOT IN ('number', 'null') THEN
      RAISE EXCEPTION 'preco_invalido: % deve ser numero ou nulo', v_chave USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  v_toca_atacado := coalesce((_preco ->> 'tocar_atacado')::boolean, false);
  v_toca_varejo := coalesce((_preco ->> 'tocar_varejo')::boolean, false);
  -- `tocar_*` verdadeiro exige a chave do valor (esvaziar e a chave presente com null; chave ausente nunca apaga em silencio)
  IF v_toca_atacado AND NOT (_preco ? 'preco_atacado_fixo') THEN
    RAISE EXCEPTION 'preco_invalido: preco_atacado_fixo e obrigatorio quando tocar_atacado e verdadeiro' USING ERRCODE = 'P0001';
  END IF;
  IF v_toca_varejo AND NOT (_preco ? 'preco_varejo_fixo') THEN
    RAISE EXCEPTION 'preco_invalido: preco_varejo_fixo e obrigatorio quando tocar_varejo e verdadeiro' USING ERRCODE = 'P0001';
  END IF;
  -- nada a gravar (so `tocar_*` falso, sem markup): e a chamada do salvar de hoje
  IF NOT (v_toca_atacado OR v_toca_varejo OR _preco ? 'markup_atacado' OR _preco ? 'markup_varejo') THEN
    RETURN public.salvar_produto_acabado(_id, _dados, _variantes, _rev_base);
  END IF;
  -- produto novo ainda nao tem onde receber o preco
  IF _id IS NULL THEN
    RAISE EXCEPTION 'preco_invalido: produto novo nao recebe preco nesta chamada' USING ERRCODE = 'P0001';
  END IF;

  -- 2. preambulo do salvar de hoje, ANTES de qualquer trava: login, modulo e pagina
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado';
  END IF;
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'Modulo Produto Acabado nao habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_produto_acabado', 'criacao_planejamento');

  -- 3. portao do preco = o dos gravadores de hoje: permissao de preco (varejo OU atacado; admin da loja nao fura, so o super admin)
  IF NOT (public._pode_editar_preco('criacao_planejamento:preco_venda') OR public._pode_editar_preco('criacao_planejamento:preco_atacado')) THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_planejamento:preco_venda|criacao_planejamento:preco_atacado' USING ERRCODE = '42501';
  END IF;

  RETURN public._salvar_produto_acabado_com_preco_core(_id, _dados, _variantes, _rev_base, _preco);
END
$function$;

REVOKE EXECUTE ON FUNCTION public._salvar_produto_acabado_com_preco_core(uuid, jsonb, jsonb, integer, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.salvar_produto_acabado_com_preco(uuid, jsonb, jsonb, integer, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_produto_acabado_com_preco(uuid, jsonb, jsonb, integer, jsonb) TO authenticated, service_role;

-- POS-CONDICAO: nada que ja existia mudou; as 2 novas no texto DEPOIS; GRANTs certos
DO $pos$
DECLARE
  f text;
  v_md5 text := '';
  v_core oid := to_regprocedure('public._salvar_produto_acabado_com_preco_core(uuid,jsonb,jsonb,integer,jsonb)');
  v_wrap oid := to_regprocedure('public.salvar_produto_acabado_com_preco(uuid,jsonb,jsonb,integer,jsonb)');
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)',
    'public._salvar_markups_produto_acabado_core(uuid,numeric,numeric)',
    'public._salvar_precos_fixo_produto_acabado_core(uuid,boolean,numeric,boolean,numeric)',
    'public._pode_editar_preco(text)',
    'public.tenant_module_enabled(text)',
    'public._seg_exige_pagina(text[])'
  ] LOOP
    v_md5 := v_md5 || md5(pg_get_functiondef(to_regprocedure(f))) || ',';
  END LOOP;
  IF v_md5 IS DISTINCT FROM current_setting('app.obrig9990_md5', true) THEN
    RAISE EXCEPTION 'obrig9990: uma das 6 funcoes que a nova chama mudou nesta migration (nao deveria)' USING ERRCODE = 'P0001';
  END IF;
  IF v_core IS NULL OR v_wrap IS NULL
     OR md5(pg_get_functiondef(v_core)) <> '7f998632f702dd5ba276d1ddebe9f245' OR md5(pg_get_functiondef(v_wrap)) <> 'd0bcb756e2dc3a28a48b7c704bd6ec0a' THEN
    RAISE EXCEPTION 'obrig9990: as 2 funcoes novas nao ficaram no texto esperado' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', v_wrap, 'EXECUTE') OR NOT has_function_privilege('authenticated', v_wrap, 'EXECUTE')
     OR has_function_privilege('anon', v_core, 'EXECUTE') OR has_function_privilege('authenticated', v_core, 'EXECUTE') THEN
    RAISE EXCEPTION 'obrig9990: GRANT inesperado (wrapper: so authenticated; _core: ninguem)' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              WHERE p.oid IN (v_core, v_wrap) AND a.privilege_type = 'EXECUTE' AND a.grantee = 0) THEN
    RAISE EXCEPTION 'obrig9990: PUBLIC ainda tem EXECUTE' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
