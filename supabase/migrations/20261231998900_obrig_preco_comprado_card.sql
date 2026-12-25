-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 9B (BANCO): o preco do card COMPRADO (revenda = Produto Acabado; importado) e o card gravados NUMA transacao so.
-- POR QUE: no Salvar do Sheet do card comprado o preco precisa estar gravado ANTES de o nucleo `salvar_card_planejamento` julgar os obrigatorios (o preco pode ser um campo exigido). Gravar o preco por OUTRA chamada antes do nucleo
--   sobe o `rev` do card (P0409 falso) e, em 2 chamadas, se o nucleo recusar depois (outro obrigatorio vazio) o preco ja ficou salvo. Aqui o preco entra e o nucleo roda dentro da MESMA transacao: se o nucleo recusa, nada fica.
-- O QUE FAZ (2 funcoes NOVAS; nenhuma funcao existente e redefinida):
--   _salvar_card_comprado_com_preco_core(os 11 argumentos do nucleo, _preco jsonb) jsonb  DEFINER, sem EXECUTE para PUBLIC/anon/authenticated (invariante 9). Faz, nesta ordem:
--     1) trava do card (a MESMA do nucleo: chave do card -> chave de cada CAD do card, em ordem -> linha do card FOR UPDATE) e a conferencia do `rev` (_rev_base NULL = sem conferencia, como no nucleo; diferente = P0409 'conflito_versao: card');
--     2) acha o produto comprado do card, DEPOIS de travar o card (invariante 8: card -> CAD -> blocos; o produto vem por ultimo);
--     3) grava o preco pelos MESMOS `_core` de hoje: revenda = markups (se vierem) e depois preco fixo; importado = so preco fixo;
--     4) le o `rev` de novo (o preco do card pode te-lo subido; ja estamos sob a trava) e chama `salvar_card_planejamento` com ele; devolve o retorno do nucleo.
--   salvar_card_comprado_com_preco(os 11 argumentos do nucleo, _preco jsonb DEFAULT NULL) jsonb  WRAPPER, EXECUTE so para authenticated (e service_role). Os 12 argumentos, na ordem do nucleo mais `_preco`.
--     `_preco` NULL, `{}` ou sem nada a gravar (so `tocar_*` falso e sem markup) = CHAMA O NUCLEO e devolve o retorno dele (mesmo efeito, mesmos erros). Com algo a gravar: antes de qualquer trava repete o preambulo do nucleo (login, modulo `criacao`,
--     pagina, posse do card com o mesmo 'nao_encontrado: modelo' P0002, para o `rev` nao virar oraculo), depois os portoes de hoje dos 3 gravadores de preco (modulo do produto + `_pode_editar_preco` de varejo OU atacado: nao furavel por admin).
-- FORMA DE `_preco` (objeto; chave AUSENTE = nao mexe; JSON null = esvazia o valor): markup_atacado, markup_varejo (SO revenda; no importado = recusa), tocar_atacado, preco_atacado_fixo, tocar_varejo, preco_varejo_fixo.
--   O valor so vale com o `tocar_*` do canal em true (como no gravador de hoje). Chave desconhecida, nao-objeto ou tipo errado = P0001 'preco_invalido: ...'. Markup so de um canal: o outro canal mantem o valor que tem (o `_core` de markup regrava os dois).
--   Card que nao e de produto comprado (interno) ou comprado sem produto ligado = P0001 'card_sem_produto_comprado'.
-- ORDEM DE TRAVAS (o que resulta): card (advisory) -> CAD do card (advisory, em ordem de id) -> linha do card -> linha do produto comprado. E a ordem do nucleo; so o produto vem depois. `salvar_produto_acabado/_importado` pegam produto -> card (a ordem
--   do proprio `_core` deles): com 2 conexoes em ordem oposta o PostgreSQL desfaz UMA delas com 40P01 (deadlock detectado), nunca trava as duas (teste obrig-preco-comprado-corrida). Ruling de 'progress.md' ja aceita a convivencia dos 2 sentidos.
-- AUDITORIA: nao ha log novo. O preco grava pelos mesmos `_core` (o gatilho de linha dos produtos e dos cards registra o AUTOR pelo login) e o nucleo audita o card como hoje; a Task 9B so junta as gravacoes numa transacao.
-- LACUNA CONHECIDA (herdada, nao fechada aqui): esvaziar um preco EXIGIDO por `_preco` (tocar = true, valor null) passa, porque a foto de antes do nucleo ja sai depois do preco. E a mesma lacuna dos 3 gravadores de hoje (estacionada para a revisao de seguranca);
--   o Sheet NAO barra pela previa (regra 12: a previa nunca recusa o que o banco aceita). Esta migration nao a abre nem a fecha.
-- GUARDAS: as funcoes que a nova chama (nucleo de 11 argumentos, os 3 `_core` de preco, `_pode_editar_preco`, `tenant_module_enabled`, `_seg_exige_pagina`) tem de existir; as 2 novas, se ja existem, tem de estar no texto DEPOIS (md5 abaixo);
--   uma assinatura so por nome; POS-CONDICAO: os md5 das 7 funcoes que ela chama NAO mudaram nesta migration (comparados com os lidos na guarda, nao com um literal: comentario diferente entre copia local e producao nao recusa), as 2 novas no texto DEPOIS e os GRANTs certos.
-- DEPENDE DE: 995000 (nucleo com a foto de antes/depois) e 20261221130000 (os 3 `_core` de preco) e 20261211110000 (`_pode_editar_preco`). Nenhuma trava de tabela (so CREATE FUNCTION): qualquer horario.
-- DEPLOY: banco ANTES do site; ordem da frente: ... 998800 -> 998900 -> SITE. Nada chama a funcao nova antes do site novo (a tela de hoje segue nos gravadores antigos).
-- VOLTA: supabase/rollback/20261231998900_obrig_preco_comprado_card_down_drop.sql (so DROP das 2 funcoes novas; recusa enquanto outra funcao de public as citar). Nao ha `_down` (nada foi redefinido: o site antigo nao as chama).
--   LIFO: o `_down` de 20261211100000 recusa enquanto QUALQUER funcao fora da lista dele citar `_pode_editar_preco`; a nova cita (como os 3 gravadores). Na volta a 998900 sai antes (e o `_down` de 20261211110000, dos 3 gravadores, tambem).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (pg_get_functiondef; ANTES = DEPOIS: nenhuma destas e redefinida) ==============================
--   public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)      c62fcd83a40dbb270cb23e7d50ce875e
--   public._salvar_precos_fixo_produto_acabado_core(uuid,boolean,numeric,boolean,numeric)                   01e3a06e4ce7e2ef5a18585ab0639faa
--   public._salvar_precos_fixo_produto_importado_core(uuid,boolean,numeric,boolean,numeric)                 9f601f6e98f02bdcdc863710cd8275a8
--   public._salvar_markups_produto_acabado_core(uuid,numeric,numeric)                                       11e58e6321a5f6dc196b9560ed0098a1
--   (os wrappers salvar_precos_fixo_produto_acabado f7cd5f6e..., salvar_precos_fixo_produto_importado dac8b020..., salvar_markups_produto_acabado 64437357... tambem ficam como estao)
--   DEPOIS (as 2 funcoes novas):
--   public._salvar_card_comprado_com_preco_core(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)   a90d4458c47d35fb0d9ad05fa820ce85
--   public.salvar_card_comprado_com_preco(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)         2e9578aa979d08c5eb9ed149526cc572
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
    'public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)',
    'public._salvar_markups_produto_acabado_core(uuid,numeric,numeric)',
    'public._salvar_precos_fixo_produto_acabado_core(uuid,boolean,numeric,boolean,numeric)',
    'public._salvar_precos_fixo_produto_importado_core(uuid,boolean,numeric,boolean,numeric)',
    'public._pode_editar_preco(text)',
    'public.tenant_module_enabled(text)',
    'public._seg_exige_pagina(text[])'
  ] LOOP
    v_oid := to_regprocedure(f);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'obrig9989: % ausente - aplique antes as migrations de que esta depende (995000, 20261221130000, 20261211110000)', f USING ERRCODE = 'P0001';
    END IF;
    v_md5 := v_md5 || md5(pg_get_functiondef(v_oid)) || ',';
  END LOOP;
  PERFORM set_config('app.obrig9989_md5', v_md5, true);
  -- (2) uma assinatura so por nome; se a funcao nova ja existe, tem de ser a desta migration (texto DEPOIS)
  FOR r IN SELECT * FROM (VALUES
      ('_salvar_card_comprado_com_preco_core', 'public._salvar_card_comprado_com_preco_core(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'a90d4458c47d35fb0d9ad05fa820ce85'),
      ('salvar_card_comprado_com_preco', 'public.salvar_card_comprado_com_preco(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', '2e9578aa979d08c5eb9ed149526cc572')
    ) AS t(nome, assinatura, depois) LOOP
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nome) > 1 THEN
      RAISE EXCEPTION 'obrig9989: % tem mais de uma assinatura - outra mudanca por cima', r.nome USING ERRCODE = 'P0001';
    END IF;
    v_oid := to_regprocedure(r.assinatura);
    IF v_oid IS NULL AND EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nome) THEN
      RAISE EXCEPTION 'obrig9989: % existe com outra assinatura - outra mudanca por cima', r.nome USING ERRCODE = 'P0001';
    END IF;
    IF v_oid IS NOT NULL AND md5(pg_get_functiondef(v_oid)) <> r.depois THEN
      RAISE EXCEPTION 'obrig9989: % ja existe com texto diferente do desta migration (md5 %)', r.nome, md5(pg_get_functiondef(v_oid)) USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._salvar_card_comprado_com_preco_core(
  _modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb, _preco jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_rev integer;
  v_prod uuid;
  v_mk_atacado numeric;
  v_mk_varejo numeric;
  v_toca_atacado boolean := coalesce((_preco ->> 'tocar_atacado')::boolean, false);
  v_toca_varejo boolean := coalesce((_preco ->> 'tocar_varejo')::boolean, false);
BEGIN
  -- 1. travas na ORDEM do nucleo (card -> CAD do card -> linha do card). A posse e o portao de pagina ja foram conferidos pelo wrapper, antes de qualquer trava.
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  PERFORM pg_advisory_xact_lock(hashtext(c.id::text)) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;

  SELECT m.rev, m.origem, m.tenant_id INTO v_rev, v_origem, v_tenant FROM public.modelos m WHERE m.id = _modelo_id FOR UPDATE;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  -- mesma conferencia e mesma mensagem do nucleo (NULL = sem conferencia)
  IF _rev_base IS NOT NULL AND v_rev IS DISTINCT FROM _rev_base THEN
    RAISE EXCEPTION 'conflito_versao: card' USING ERRCODE = 'P0409';
  END IF;

  -- 2. o produto comprado do card, so agora que o card esta travado. A origem e o modulo foram conferidos pelo wrapper; conferidos de novo porque a origem e do card travado.
  IF v_origem = 'revenda' THEN
    IF NOT public.tenant_module_enabled('produto_acabado') THEN
      RAISE EXCEPTION 'Modulo Produto Acabado nao habilitado para esta loja' USING ERRCODE = '42501';
    END IF;
    SELECT pa.id, pa.markup_atacado, pa.markup_varejo INTO v_prod, v_mk_atacado, v_mk_varejo
      FROM public.produtos_acabados pa WHERE pa.modelo_id = _modelo_id AND pa.tenant_id = v_tenant;
  ELSIF v_origem = 'importado' THEN
    IF NOT public.tenant_module_enabled('produto_importado') THEN
      RAISE EXCEPTION 'Modulo Produto Importado nao habilitado para esta loja' USING ERRCODE = '42501';
    END IF;
    IF _preco ? 'markup_atacado' OR _preco ? 'markup_varejo' THEN
      RAISE EXCEPTION 'preco_invalido: markup nao se aplica ao produto importado' USING ERRCODE = 'P0001';
    END IF;
    SELECT pi.id INTO v_prod FROM public.produtos_importados pi WHERE pi.modelo_id = _modelo_id AND pi.tenant_id = v_tenant;
  END IF;
  IF v_prod IS NULL THEN
    RAISE EXCEPTION 'card_sem_produto_comprado: o card nao tem produto comprado ligado' USING ERRCODE = 'P0001';
  END IF;

  -- 3. o preco, pelos mesmos gravadores internos de hoje. Revenda: markups (so as chaves que vieram; o canal sem chave mantem o valor) e depois o preco fixo.
  IF v_origem = 'revenda' THEN
    IF _preco ? 'markup_atacado' OR _preco ? 'markup_varejo' THEN
      PERFORM public._salvar_markups_produto_acabado_core(
        v_prod,
        CASE WHEN _preco ? 'markup_atacado' THEN (_preco ->> 'markup_atacado')::numeric ELSE v_mk_atacado END,
        CASE WHEN _preco ? 'markup_varejo' THEN (_preco ->> 'markup_varejo')::numeric ELSE v_mk_varejo END);
    END IF;
    IF v_toca_atacado OR v_toca_varejo THEN
      PERFORM public._salvar_precos_fixo_produto_acabado_core(
        v_prod, v_toca_atacado, (_preco ->> 'preco_atacado_fixo')::numeric, v_toca_varejo, (_preco ->> 'preco_varejo_fixo')::numeric);
    END IF;
  ELSE
    IF v_toca_atacado OR v_toca_varejo THEN
      PERFORM public._salvar_precos_fixo_produto_importado_core(
        v_prod, v_toca_atacado, (_preco ->> 'preco_atacado_fixo')::numeric, v_toca_varejo, (_preco ->> 'preco_varejo_fixo')::numeric);
    END IF;
  END IF;

  -- 4. o preco pode ter subido o rev do card: le de novo (a trava do card e nossa) e entrega ao nucleo, que confere de novo sem risco de conflito falso.
  SELECT m.rev INTO v_rev FROM public.modelos m WHERE m.id = _modelo_id;
  RETURN public.salvar_card_planejamento(_modelo_id, _header, v_rev, _bom, _etiquetas, _cad, _mo, _grade_revenda, _revisao, _flags, _colaboradores);
END
$function$;

CREATE OR REPLACE FUNCTION public.salvar_card_comprado_com_preco(
  _modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb DEFAULT NULL::jsonb, _preco jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_chave text;
  v_toca_atacado boolean;
  v_toca_varejo boolean;
BEGIN
  -- 1. forma de `_preco`. Vazio = o nucleo, sem mais nada (mesmos efeitos, mesmos erros).
  _preco := NULLIF(_preco, 'null'::jsonb);
  IF _preco IS NOT NULL AND jsonb_typeof(_preco) <> 'object' THEN
    RAISE EXCEPTION 'preco_invalido: esperado um objeto' USING ERRCODE = 'P0001';
  END IF;
  IF _preco IS NULL OR _preco = '{}'::jsonb THEN
    RETURN public.salvar_card_planejamento(_modelo_id, _header, _rev_base, _bom, _etiquetas, _cad, _mo, _grade_revenda, _revisao, _flags, _colaboradores);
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
  -- nada a gravar (so `tocar_*` falso, sem markup): e a chamada do nucleo
  IF NOT (v_toca_atacado OR v_toca_varejo OR _preco ? 'markup_atacado' OR _preco ? 'markup_varejo') THEN
    RETURN public.salvar_card_planejamento(_modelo_id, _header, _rev_base, _bom, _etiquetas, _cad, _mo, _grade_revenda, _revisao, _flags, _colaboradores);
  END IF;

  -- 2. preambulo do nucleo, ANTES de qualquer trava: login, modulo, pagina e posse (id alheio ou inexistente = o mesmo 'nao_encontrado: modelo'; o `rev` nunca vira oraculo)
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Modulo criacao nao habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  SELECT m.tenant_id, m.origem INTO v_tenant, v_origem
    FROM public.modelos m
   WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin());
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;

  -- 3. portoes do preco = os dos gravadores de hoje: modulo do produto e permissao de preco (varejo OU atacado; admin da loja nao fura, so o super admin)
  IF v_origem = 'revenda' THEN
    IF NOT public.tenant_module_enabled('produto_acabado') THEN
      RAISE EXCEPTION 'Modulo Produto Acabado nao habilitado para esta loja' USING ERRCODE = '42501';
    END IF;
  ELSIF v_origem = 'importado' THEN
    IF NOT public.tenant_module_enabled('produto_importado') THEN
      RAISE EXCEPTION 'Modulo Produto Importado nao habilitado para esta loja' USING ERRCODE = '42501';
    END IF;
    IF _preco ? 'markup_atacado' OR _preco ? 'markup_varejo' THEN
      RAISE EXCEPTION 'preco_invalido: markup nao se aplica ao produto importado' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    RAISE EXCEPTION 'card_sem_produto_comprado: o card nao e de produto comprado' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (public._pode_editar_preco('criacao_planejamento:preco_venda') OR public._pode_editar_preco('criacao_planejamento:preco_atacado')) THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_planejamento:preco_venda|criacao_planejamento:preco_atacado' USING ERRCODE = '42501';
  END IF;

  RETURN public._salvar_card_comprado_com_preco_core(_modelo_id, _header, _rev_base, _bom, _etiquetas, _cad, _mo, _grade_revenda, _revisao, _flags, _colaboradores, _preco);
END
$function$;

REVOKE EXECUTE ON FUNCTION public._salvar_card_comprado_com_preco_core(uuid, jsonb, integer, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.salvar_card_comprado_com_preco(uuid, jsonb, integer, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_card_comprado_com_preco(uuid, jsonb, integer, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) TO authenticated, service_role;

-- POS-CONDICAO: nada que ja existia mudou; as 2 novas no texto DEPOIS; GRANTs certos
DO $pos$
DECLARE
  f text;
  v_md5 text := '';
  v_core oid := to_regprocedure('public._salvar_card_comprado_com_preco_core(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)');
  v_wrap oid := to_regprocedure('public.salvar_card_comprado_com_preco(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)');
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)',
    'public._salvar_markups_produto_acabado_core(uuid,numeric,numeric)',
    'public._salvar_precos_fixo_produto_acabado_core(uuid,boolean,numeric,boolean,numeric)',
    'public._salvar_precos_fixo_produto_importado_core(uuid,boolean,numeric,boolean,numeric)',
    'public._pode_editar_preco(text)',
    'public.tenant_module_enabled(text)',
    'public._seg_exige_pagina(text[])'
  ] LOOP
    v_md5 := v_md5 || md5(pg_get_functiondef(to_regprocedure(f))) || ',';
  END LOOP;
  IF v_md5 IS DISTINCT FROM current_setting('app.obrig9989_md5', true) THEN
    RAISE EXCEPTION 'obrig9989: uma das 7 funcoes que a nova chama mudou nesta migration (nao deveria)' USING ERRCODE = 'P0001';
  END IF;
  IF v_core IS NULL OR v_wrap IS NULL
     OR md5(pg_get_functiondef(v_core)) <> 'a90d4458c47d35fb0d9ad05fa820ce85' OR md5(pg_get_functiondef(v_wrap)) <> '2e9578aa979d08c5eb9ed149526cc572' THEN
    RAISE EXCEPTION 'obrig9989: as 2 funcoes novas nao ficaram no texto esperado' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', v_wrap, 'EXECUTE') OR NOT has_function_privilege('authenticated', v_wrap, 'EXECUTE')
     OR has_function_privilege('anon', v_core, 'EXECUTE') OR has_function_privilege('authenticated', v_core, 'EXECUTE') THEN
    RAISE EXCEPTION 'obrig9989: GRANT inesperado (wrapper: so authenticated; _core: ninguem)' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              WHERE p.oid IN (v_core, v_wrap) AND a.privilege_type = 'EXECUTE' AND a.grantee = 0) THEN
    RAISE EXCEPTION 'obrig9989: PUBLIC ainda tem EXECUTE' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
