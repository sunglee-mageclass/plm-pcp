-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 6 do plano (decisoes D6, R1, R4 e R5 do dono): o liga/desliga da loja ("exige_envio") passa a valer no "Enviar a Explosao" e no "Enviar/Reenviar para PCP". Vale so para a loja com a
-- regra ligada (lista do super admin + coluna escolhida) e com o liga/desliga LIGADO (o padrao de nascenca); sem isso a unica mudanca visivel e UMA chamada extra que devolve vazio.
-- O QUE FAZ:
--   1) 3 funcoes novas, TODAS sem EXECUTE para PUBLIC/anon/authenticated (invariante 9; so as RPCs DEFINER do banco as chamam):
--      _obrig_faltas_envio(loja, card) text[] STABLE DEFINER = os obrigatorios que a posicao de AGORA do card exige e que estao vazios no avaliador das condicoes; '{}' se a loja nao tem a regra ligada, se o liga/desliga esta desligado ou se
--        o card nao existe. A loja que vale e SEMPRE a do CARD (M-2): o argumento da loja nao e usado para decidir nada (super admin envia card de outra loja).
--        Card FORA do kanban (Ordem de Criacao desligada, que a pessoa consegue por gravacao direta): vale a coluna gravada, a mesma que o portao do envio usa; sem isso desligar a Ordem antes de enviar dava a volta (Step 4b). Reprovado segue sem exigido.
--      _obrig_exigir_envio(loja, card) void DEFINER = havendo falta, P0001 'obrigatorios_faltando_envio: <card>=<chaves na ordem do catalogo>' (o prefixo ja existia na lista fechada da recusa).
--      _obrig_conferir_campos_envio(loja, card, obs tecnicas, ficha de medida) void DEFINER = MENOR 4: o envio grava estes 2 valores no CAD (nao no card); por isso o retrato do card nao os enxerga e a conferencia e pelos ARGUMENTOS (NULL = nao
--        mexe; so conta valor diferente do que o card ja tem, sem espaco nas pontas, '' = vazio). Sem depender do liga/desliga: o veredito e o da regra 3 do Sheet (mudar um campo com outro exigido vazio so passa se o campo mudado e ele mesmo um
--        exigido cumprido; Obs. Tecnicas nunca e: 'outra mudanca'). Como o envio nao grava a ficha no card, a condicao 'ficha anexada' continua sendo a do card.
--   2) 3 RPCs que ja existiam ganham a conferencia (cada uma: so as instrucoes abaixo; o texto antigo e o de 20261103100000 / 20261231700000 e os md5 de ANTES estao no cabecalho ACCEPTED-MD5):
--      enviar_modelo_para_cad (wrapper): D1 a loja do card ANTES de conferir (a recusa de loja estava no _core, depois do ponto novo: sem isso a pessoa de outra loja receberia 'obrigatorios_faltando_envio' e descobriria que o card existe e quais campos
--        estao vazios) com a MESMA recusa e a MESMA mensagem do _core; D2 a chave do card (a do Salvar do Sheet e do _core; advisory de transacao e reentrante) ANTES de ler o card; depois _obrig_exigir_envio (D6/R1, liga/desliga) e
--        _obrig_conferir_campos_envio (sempre). O _core nao muda.
--      salvar_explosao (mesma assinatura de 6 argumentos): R4+R5: confere no 1o "Enviar para PCP" (produto ainda nao enviado: SEMPRE, com ou sem a marca) e no "Reenviar para PCP" PELO BOTAO (produto enviado + a marca da transacao
--        app.obrig_botao_pcp, ligada so pela enviar_explosao_pcp); o Salvar comum NAO confere, nem quando refaz a baixa de produto ja enviado (R5), nem com _enviar = false (D5). A conferencia fica logo depois da leitura que vale do enviado_corte
--        (linha do produto trancada) e ANTES dos 3 gravadores: a recusa nao deixa nada gravado. D2: com _enviar, a chave do card (a mesma do Salvar do Sheet) e pega ANTES da trava do corte da loja e da linha do produto (ordem: card -> corte da loja ->
--        linha do produto; o Reverter pega corte -> linha e nunca a do card). Efeito: o Salvar confirmado passa a esperar um Salvar do Sheet em andamento no mesmo card (ms).
--      baixar_estoque_tecido_corte (mesma assinatura (uuid,integer)): I-1 da conferencia final: e a 2a RPC que faz o 1o envio (o _core da baixa marca enviado_corte = true sem condicao; a tela nao a chama mais, mas o EXECUTE segue com authenticated):
--        produto ainda nao enviado confere (liga/desliga); produto ja enviado so refaz a baixa e passa (nao e o botao Reenviar). Pontos: declaracao v_modelo, a leitura do CAD passa a ler tambem o modelo, a chave do card (D2, mesma ordem acima) e o
--        IF NOT v_env logo depois da leitura que vale do enviado_corte. NAO se revoga o EXECUTE (aposentar = ocultar primeiro: decisao do dono).
--   3) RPC nova enviar_explosao_pcp(cad, variantes, aviamentos, etiquetas, rev) jsonb, SECURITY INVOKER: o sinal proprio do botao "Enviar para PCP"/"Reenviar para PCP" (R5). Liga a marca da transacao, chama salvar_explosao com _enviar = true e
--      desliga a marca. Nao repete portao nenhum (modulo, pagina, loja, versao, trava do corte e conferencia das linhas continuam TODOS dentro de salvar_explosao): por ser INVOKER nao da a ninguem o que a pessoa ja nao tenha. A marca so deixa a regra
--      MAIS dura (ligada a mao so faz conferir): o contrario de uma marca que libera, que seria fechada.
-- OUTROS CAMINHOS de cad.enviado_corte false -> true (avaliado em 24/dez na copia local): nao ha. So 2 funcoes gravam a coluna (o _core da baixa = true e o do Reverter = false); o _core da baixa e chamado de verdade por salvar_explosao e
--   baixar_estoque_tecido_corte; authenticated/anon nao tem INSERT nem UPDATE na coluna; nenhuma regra/visao gravavel/Edge Function. O teste pcp_primeiro_envio_so_duas_portas reprova se aparecer um 3o gravador ou um 3o chamador.
-- JANELA DO DEPLOY (banco ANTES do site): o site antigo segue chamando salvar_explosao direto no Reenviar, entao o reenvio so passa a conferir quando o site novo subir (que chama enviar_explosao_pcp); o 1o envio confere desde esta migration, pelas duas
--   RPCs. Na volta (site antes do banco) nada chama a RPC nova; ela so sai no _down_drop.
-- GUARDAS: cada uma das 3 RPCs so entra se o md5 vivo for o ANTES ou o DEPOIS; as 4 funcoes novas, se ja existem, tem de estar no texto DEPOIS; uma assinatura so por nome; as dependencias (993000..997500 e a 700000) tem de estar aplicadas.
-- DEPENDE DE: 993000 a 997500 (as funcoes _obrig_* e o avaliador) e 700000 (o texto de salvar_explosao e baixar_estoque_tecido_corte). Nenhuma trava de tabela (so CREATE OR REPLACE): qualquer horario.
-- DEPLOY: banco ANTES do site; ordem da frente: ... 997500 -> 998000 -> 998500 ... SITE. As migrations seguintes CITAM estas funcoes: nao desfazer sem desfazer antes as seguintes (LIFO).
-- VOLTA: supabase/rollback/20261231998000_obrig_envio_down.sql (devolve as 3 RPCs ao texto de ANTES; as 4 funcoes novas FICAM, inertes: a enviar_explosao_pcp so repassa a chamada ao texto antigo) e, depois e opcional, ..._down_drop.sql (DROP das 4;
--   recusa enquanto outra funcao as citar). LIFO com a 700000: o _down desta tem de sair ANTES do _down da 700000 (a guarda dele exige o texto da 700000).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public.enviar_modelo_para_cad(uuid,text,text)
--       ANTES  55a928b741d40435535382ed9e03a5ec (texto de 20261103100000_mod_gates_rpcs.sql, igual ao vivo)
--       DEPOIS 96834db1d2ccac4afe2e12443a5671a7
--   public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)
--       ANTES  220e8dc770609975faa51f15d21a226b (texto de 20261231700000_explosao_baixa_ao_salvar.sql, igual ao vivo)
--       DEPOIS 6f1fd43c1d407792a22af9fb28d84638
--   public.baixar_estoque_tecido_corte(uuid,integer)
--       ANTES  dda4d222f3117ee89d33b27215aeecb1 (texto de 20261231700000_explosao_baixa_ao_salvar.sql, igual ao vivo)
--       DEPOIS 069cc4b03649e97e20bd7024d75aff33
--   public._obrig_faltas_envio(uuid,uuid)                                 DEPOIS d77372ae2d9839f8354d3158f75204e2
--   public._obrig_exigir_envio(uuid,uuid)                                 DEPOIS 083af30adbb35299abdccf2fa5668509
--   public._obrig_conferir_campos_envio(uuid,uuid,text,text)              DEPOIS b60af0b232715aa1d6533d66b3683b9b
--   public.enviar_explosao_pcp(uuid,jsonb,jsonb,jsonb,integer)            DEPOIS 5bca70bb3ba90c97f5fea5c616e4374d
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
  IF to_regprocedure('public._obrig_ativo(uuid)') IS NULL OR to_regprocedure('public._obrig_cfg(uuid)') IS NULL OR to_regprocedure('public._obrig_exigidos(uuid,boolean,text)') IS NULL
     OR to_regprocedure('public._obrig_veredito(text[],jsonb,text[],boolean)') IS NULL OR to_regprocedure('public._obrig_posicoes(uuid,uuid[])') IS NULL
     OR to_regprocedure('public._obrig_recusar(jsonb,text)') IS NULL OR to_regprocedure('public._avaliar_condicoes_kanban_core(uuid,uuid[])') IS NULL THEN
    RAISE EXCEPTION 'obrig998_dep: as migrations 20261231993000 a 20261231997500 (o catalogo, a regua, o veredito e o conferente) precisam estar aplicadas antes' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._explosao_baixa_registrar(uuid,boolean,jsonb,jsonb,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'obrig998_dep: a 20261231700000_explosao_baixa_ao_salvar precisa estar aplicada antes (o texto de salvar_explosao e baixar_estoque_tecido_corte que esta migration troca e o da 700000)' USING ERRCODE = 'P0001';
  END IF;
  -- uma assinatura so por nome
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'enviar_modelo_para_cad') <> 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'salvar_explosao') <> 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'baixar_estoque_tecido_corte') <> 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'enviar_explosao_pcp') > 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_obrig_faltas_envio', '_obrig_exigir_envio', '_obrig_conferir_campos_envio')) > 3 THEN
    RAISE EXCEPTION 'obrig998_fn: as 3 RPCs nao existem exatamente com as assinaturas esperadas (ou ha sobrecarga estranha das funcoes desta migration)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public.enviar_modelo_para_cad(uuid,text,text)', '55a928b741d40435535382ed9e03a5ec', '96834db1d2ccac4afe2e12443a5671a7'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', '220e8dc770609975faa51f15d21a226b', '6f1fd43c1d407792a22af9fb28d84638'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', 'dda4d222f3117ee89d33b27215aeecb1', '069cc4b03649e97e20bd7024d75aff33')
    ) AS x(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig998_fn: % com texto inesperado (md5 %) - outra mudanca por cima; gere de novo a partir do texto vivo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 4 funcoes novas, se ja existem, tem de estar no texto DEPOIS (reaplicar e idempotente; outro texto = outra mudanca por cima)
  FOR r IN SELECT x.sig, x.depois FROM (VALUES
      ('public._obrig_faltas_envio(uuid,uuid)', 'd77372ae2d9839f8354d3158f75204e2'),
      ('public._obrig_exigir_envio(uuid,uuid)', '083af30adbb35299abdccf2fa5668509'),
      ('public._obrig_conferir_campos_envio(uuid,uuid,text,text)', 'b60af0b232715aa1d6533d66b3683b9b'),
      ('public.enviar_explosao_pcp(uuid,jsonb,jsonb,jsonb,integer)', '5bca70bb3ba90c97f5fea5c616e4374d')
    ) AS x(sig, depois) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.depois THEN
        RAISE EXCEPTION 'obrig998_fn: % ja existe com texto inesperado (md5 %)', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._obrig_faltas_envio(_tenant uuid, _modelo_id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_t    uuid;
  v_comp boolean;
  v_pos  text;
  v_ex   text[];
  v_cond jsonb;
BEGIN
  IF _modelo_id IS NULL THEN
    RETURN '{}'::text[];
  END IF;
  -- a loja que vale e SEMPRE a do card (M-2): nunca a de quem chama nem a recebida em _tenant (super admin envia card de outra loja); card que nao existe = nada a conferir
  SELECT m.tenant_id, coalesce(m.origem, 'interno') IN ('revenda', 'importado') INTO v_t, v_comp FROM public.modelos m WHERE m.id = _modelo_id;
  IF v_t IS NULL THEN
    RETURN '{}'::text[];
  END IF;
  -- loja sem a regra ligada, ou com o liga/desliga do envio desligado: o envio nao e travado
  IF NOT public._obrig_ativo(v_t) OR NOT coalesce((public._obrig_cfg(v_t) ->> 'exige_envio')::boolean, true) THEN
    RETURN '{}'::text[];
  END IF;
  -- exigidos pela posicao de AGORA do card (a mesma conta do gate do kanban; Reprovado = sem posicao = nada exigido)
  v_pos := public._obrig_posicoes(v_t, ARRAY[_modelo_id]) ->> _modelo_id::text;
  IF v_pos IS NULL THEN
    -- card FORA do kanban (Ordem de Criacao desligada): o portao do envio olha a coluna gravada, entao a conferencia tambem (senao desligar a Ordem antes de enviar dava a volta). Reprovado segue sem exigido
    SELECT m.status_desenvolvimento INTO v_pos FROM public.modelos m
     WHERE m.id = _modelo_id AND NOT coalesce(m.ordem_criacao_enviada, false) AND public._kanban_norm(m.status_planejamento) IS DISTINCT FROM 'reprovado';
  END IF;
  v_ex := public._obrig_exigidos(v_t, v_comp, v_pos);
  IF cardinality(v_ex) = 0 THEN
    RETURN '{}'::text[];
  END IF;
  -- vazio = a condicao nao e verdadeira no avaliador (card fora da resposta = tudo vazio: nunca passa sem conferir); a ordem e a do catalogo
  v_cond := coalesce(public._avaliar_condicoes_kanban_core(v_t, ARRAY[_modelo_id]) -> _modelo_id::text, '{}'::jsonb);
  RETURN ARRAY(SELECT e.k FROM unnest(v_ex) WITH ORDINALITY AS e(k, o) WHERE (v_cond -> e.k) IS DISTINCT FROM 'true'::jsonb ORDER BY e.o);
END
$function$;

CREATE OR REPLACE FUNCTION public._obrig_exigir_envio(_tenant uuid, _modelo_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_f text[];
BEGIN
  v_f := public._obrig_faltas_envio(_tenant, _modelo_id);
  IF cardinality(v_f) > 0 THEN
    PERFORM public._obrig_recusar(jsonb_build_object(_modelo_id::text, to_jsonb(v_f)), 'obrigatorios_faltando_envio');
  END IF;
END
$function$;

CREATE OR REPLACE FUNCTION public._obrig_conferir_campos_envio(_tenant uuid, _modelo_id uuid, _observacoes_tecnicas text, _ficha_medida_url text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_t      uuid;
  v_comp   boolean;
  v_obs    text;
  v_ficha  text;
  v_un     text[] := '{}'::text[];
  v_pos    text;
  v_ex     text[];
  v_cond   jsonb;
  v_faltam text[];
BEGIN
  IF _modelo_id IS NULL THEN
    RETURN;
  END IF;
  -- a loja que vale e a do card (M-2); card que nao existe = nada a conferir. NAO depende do liga/desliga do envio: so da regra estar ligada na loja
  SELECT m.tenant_id, coalesce(m.origem, 'interno') IN ('revenda', 'importado'), m.observacoes_tecnicas, m.ficha_medida_url INTO v_t, v_comp, v_obs, v_ficha FROM public.modelos m WHERE m.id = _modelo_id;
  IF v_t IS NULL OR NOT public._obrig_ativo(v_t) THEN
    RETURN;
  END IF;
  -- o envio grava estes 2 valores no CAD, nao no card: o retrato do card nao os enxerga e a conferencia e pelos ARGUMENTOS (argumento NULL = nao mexe; so conta o que e diferente do que o card ja tem)
  IF _observacoes_tecnicas IS NOT NULL AND nullif(btrim(_observacoes_tecnicas), '') IS DISTINCT FROM nullif(btrim(v_obs), '') THEN
    v_un := v_un || 'col:observacoes_tecnicas'::text;
  END IF;
  IF _ficha_medida_url IS NOT NULL AND nullif(btrim(_ficha_medida_url), '') IS DISTINCT FROM nullif(btrim(v_ficha), '') THEN
    v_un := v_un || 'col:ficha_medida_url'::text;
  END IF;
  IF cardinality(v_un) = 0 THEN
    RETURN;
  END IF;
  v_pos := public._obrig_posicoes(v_t, ARRAY[_modelo_id]) ->> _modelo_id::text;
  IF v_pos IS NULL THEN
    -- card FORA do kanban (Ordem de Criacao desligada): vale a coluna gravada, a mesma do portao do envio
    SELECT m.status_desenvolvimento INTO v_pos FROM public.modelos m
     WHERE m.id = _modelo_id AND NOT coalesce(m.ordem_criacao_enviada, false) AND public._kanban_norm(m.status_planejamento) IS DISTINCT FROM 'reprovado';
  END IF;
  v_ex := public._obrig_exigidos(v_t, v_comp, v_pos);
  IF cardinality(v_ex) = 0 THEN
    RETURN;
  END IF;
  v_cond := coalesce(public._avaliar_condicoes_kanban_core(v_t, ARRAY[_modelo_id]) -> _modelo_id::text, '{}'::jsonb);
  v_faltam := public._obrig_veredito(v_ex, v_cond, v_un, true);
  IF cardinality(v_faltam) > 0 THEN
    PERFORM public._obrig_recusar(jsonb_build_object(_modelo_id::text, to_jsonb(v_faltam)));
  END IF;
END
$function$;

CREATE OR REPLACE FUNCTION public.enviar_modelo_para_cad(_modelo_id uuid, _observacoes_tecnicas text DEFAULT NULL::text, _ficha_medida_url text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid;
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501'; END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3c] permissao de PAGINA no servidor (Reforco de seguranca S3c, P-231 = D2 A): exige EDITAR criacao_desenvolvimento.
  PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
  -- (998000 D1) a loja do CARD vem ANTES de qualquer conferencia dos obrigatorios (sem oraculo entre lojas): mesma recusa e mesma mensagem do _core; o super admin passa (e e julgado pela loja do card).
  SELECT m.tenant_id INTO v_tenant FROM public.modelos m WHERE m.id = _modelo_id;
  IF v_tenant IS NOT NULL AND v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este modelo';
  END IF;
  -- (998000 D2) a conferencia le o card DEPOIS de pegar a chave do card, a MESMA do Salvar do Sheet e do _core (reentrante): o Sheet que esvazia um campo ou termina antes (a conferencia ve o vazio) ou espera este envio acabar.
  IF v_tenant IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  END IF;
  -- (998000 D6/R1) obrigatorios exigidos do card, so com o liga/desliga da loja; e (MENOR 4) os campos que o envio grava no CAD (Obs. Tecnicas e Ficha de Medida), sempre.
  PERFORM public._obrig_exigir_envio(v_tenant, _modelo_id);
  PERFORM public._obrig_conferir_campos_envio(v_tenant, _modelo_id, _observacoes_tecnicas, _ficha_medida_url);
  RETURN public._enviar_modelo_para_cad_core(_modelo_id, _observacoes_tecnicas, _ficha_medida_url);
END $function$
;

CREATE OR REPLACE FUNCTION public.salvar_explosao(_cad_id uuid, _variantes jsonb DEFAULT '[]'::jsonb, _aviamentos jsonb DEFAULT '[]'::jsonb, _etiquetas jsonb DEFAULT '[]'::jsonb, _rev_base integer DEFAULT NULL::integer, _enviar boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_modelo uuid; v_rev integer; v_baixa jsonb := jsonb_build_object('deficit', '[]'::jsonb);
  v_antes jsonb; v_depois jsonb; v_diff jsonb;
  v_ja boolean; v_det text; v_vz0 jsonb; v_vz1 jsonb; v_novo_avi jsonb; v_novo_etq jsonb;
  v_env0 boolean; v_env boolean; v_fb0 jsonb; v_fb1 jsonb; v_cor0 jsonb; v_mudou boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Nao autenticado' USING ERRCODE='42501'; END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Modulo criacao nao habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  SELECT tenant_id, modelo_id INTO v_tenant, v_modelo FROM public.cad WHERE id = _cad_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'nao_encontrado: cad' USING ERRCODE='P0002'; END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissao para este CAD' USING ERRCODE='42501';
  END IF;
  -- (700000 D4/D5) produto JA enviado (ou envio em curso): a trava do corte da loja vem ANTES da versao do produto (a ordem do Reverter: corte da loja -> produto). Sem isso, Salvar confirmado e Reverter
  -- o corte no mesmo produto se travam um no outro (40P01). Esta 1a leitura NAO e trancada: so decide a ordem. Em produto enviado a versao da tela e OBRIGATORIA (sem ela nao da para saber se outra pessoa mexeu).
  v_env0 := coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
  IF v_env0 AND _rev_base IS NULL THEN
    RAISE EXCEPTION 'explosao_rev_obrigatoria: recarregue a pagina e salve de novo' USING ERRCODE = 'P0001';
  END IF;
  -- (998000 D2) quem confere os obrigatorios (so o Enviar/Reenviar: _enviar) le o card DEPOIS de pegar a chave do card, a MESMA do Salvar do Sheet: o Sheet que esvazia um campo ou termina antes (o envio ve o vazio e recusa) ou espera este envio acabar.
  -- A chave do card vem ANTES da trava do corte e da linha do produto (ordem: card -> corte da loja -> linha do produto); nunca se pede a chave do card segurando a linha do produto.
  IF coalesce(_enviar, false) AND v_modelo IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || v_modelo::text));
  END IF;
  IF v_env0 OR coalesce(_enviar, false) THEN
    PERFORM pg_advisory_xact_lock(hashtext('corte_tenant:' || v_tenant::text));  -- a mesma chave do _baixar_estoque_tecido_corte_core (reentrante: o core a pede de novo sem travar)
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);  -- UMA vez, rev real
  IF _rev_base IS NULL THEN
    -- (700000 M-3) sem versao a linha do produto NAO era trancada: o envio de outra pessoa que terminasse depois da leitura abaixo deixaria este Salvar gravar quantidade sem refazer a baixa. Tranca a linha tambem sem versao
    -- (a mesma posicao da trava com versao: corte da loja -> linha do produto; este Salvar so pega a chave do card quando _enviar, ANTES de tudo, e nunca a do CAD, entao nunca pede uma chave segurando a linha).
    PERFORM 1 FROM public.cad k WHERE k.id = _cad_id FOR UPDATE;
  END IF;
  -- leitura que vale (com a linha do produto trancada): se entre a 1a leitura e a trava outro envio marcou o produto como enviado, esta chamada nao tem a trava do corte da loja - refaz.
  v_env := coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
  -- (998000 R1/R4/R5) obrigatorios no envio ao PCP, antes de qualquer gravacao (a recusa nao deixa nada gravado) e segundo o liga/desliga da loja: o 1o envio (produto ainda nao enviado) confere SEMPRE, com ou sem a marca; produto ja enviado so confere pelo botao
  -- Reenviar (a marca app.obrig_botao_pcp, ligada so pela funcao do botao); o Salvar que refaz a baixa de produto ja enviado NAO confere; _enviar = false nunca confere. A marca so deixa a regra MAIS dura.
  IF coalesce(_enviar, false) AND (NOT v_env OR coalesce(current_setting('app.obrig_botao_pcp', true), '') = '1') THEN
    PERFORM public._obrig_exigir_envio(v_tenant, v_modelo);
  END IF;
  IF v_env AND NOT (v_env0 OR coalesce(_enviar, false)) THEN
    RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
  END IF;
  -- (I3) card JA enviado ao corte (cad.enviado_corte) + Salvar SEM enviar: trocar um numero conferido por vazio mexeria na baixa de aviamento/insumo (calculada ao vivo sobre o CAD enviado) sem portao.
  -- Foto dos "vazios" ANTES, pela MESMA regra do portao (_explosao_exige_conferencia: grupo aviamento x variante = todas as linhas NULL; insumo = NULL e nada por tamanho).
  v_ja := NOT coalesce(_enviar, false) AND coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
  IF v_ja THEN
    BEGIN
      PERFORM public._explosao_exige_conferencia(_cad_id);
      v_vz0 := '{"aviamentos":[],"insumos":[]}'::jsonb;
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
      GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
      v_vz0 := v_det::jsonb;
    END;
  END IF;
  BEGIN
    v_antes := public._explosao_foto(_cad_id);  -- foto do "a separar/a enviar" ANTES (Auditoria); se falhar, o Salvar segue sem o evento
  EXCEPTION WHEN OTHERS THEN
    v_antes := NULL;
  END;
  IF v_env THEN
    -- (700000 D3) foto do que mexe no estoque ANTES (metragem por cor, "a separar" por grupo, "a enviar" por linha e por tamanho) e o livro da baixa por cor (enviada/baixada/falta).
    -- FORA de qualquer bloco que engole erro: o registro de uma mudanca de baixa e critico (falhou, a txn inteira volta). A foto do 64o (rotulos) e refeita aqui, sem engolir erro.
    v_fb0 := public._explosao_baixa_foto(_cad_id);
    v_cor0 := public._explosao_baixa_conta(ARRAY[_cad_id]);
    v_antes := public._explosao_foto(_cad_id);
  END IF;
  PERFORM public._salvar_explosao_metragem_core(_cad_id, _variantes);
  PERFORM public._salvar_explosao_aviamento_separar_core(_cad_id, _aviamentos);
  PERFORM public._salvar_explosao_etiqueta_enviar_core(_cad_id, _etiquetas);
  IF v_ja THEN
    -- (I3) vazios DEPOIS menos vazios ANTES = linhas que passaram de numero para vazio: recusa o Salvar inteiro (P0001; a txn volta; DETAIL no formato do portao).
    -- 0 passa; vazio que ja era vazio passa; fora do BEGIN...EXCEPTION da Auditoria (o RAISE nao pode ser engolido).
    BEGIN
      PERFORM public._explosao_exige_conferencia(_cad_id);
      v_vz1 := '{"aviamentos":[],"insumos":[]}'::jsonb;
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
      GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
      v_vz1 := v_det::jsonb;
    END;
    SELECT jsonb_agg(e.v ORDER BY e.o) INTO v_novo_avi
      FROM jsonb_array_elements(coalesce(v_vz1 -> 'aviamentos', '[]'::jsonb)) WITH ORDINALITY AS e(v, o)
     WHERE NOT (coalesce(v_vz0 -> 'aviamentos', '[]'::jsonb) @> jsonb_build_array(e.v));
    SELECT jsonb_agg(e.v ORDER BY e.o) INTO v_novo_etq
      FROM jsonb_array_elements(coalesce(v_vz1 -> 'insumos', '[]'::jsonb)) WITH ORDINALITY AS e(v, o)
     WHERE NOT (coalesce(v_vz0 -> 'insumos', '[]'::jsonb) @> jsonb_build_array(e.v));
    IF v_novo_avi IS NOT NULL OR v_novo_etq IS NOT NULL THEN
      RAISE EXCEPTION 'explosao_esvaziar_enviado: aviamentos=% insumos=%',
        coalesce(jsonb_array_length(v_novo_avi), 0), coalesce(jsonb_array_length(v_novo_etq), 0)
        USING ERRCODE = 'P0001',
              DETAIL = jsonb_build_object('aviamentos', coalesce(v_novo_avi, '[]'::jsonb), 'insumos', coalesce(v_novo_etq, '[]'::jsonb))::text;
    END IF;
  END IF;
  IF v_env THEN
    -- (700000 D1/D3) produto JA enviado: compara o GRAVADO antes e depois deste Salvar (vazio <> 0; metragem por cor, "a separar" por grupo, "a enviar" por linha e mapa por tamanho; folhas nao contam).
    -- Mudou e o Salvar NAO confirma (_enviar = false): recusa; a txn volta e desfaz o que os 3 gravadores acabaram de escrever. Fica DEPOIS do bloco (I3) de cima: esvaziar uma linha segue dando explosao_esvaziar_enviado.
    v_fb1 := public._explosao_baixa_foto(_cad_id);
    v_mudou := v_fb0 IS DISTINCT FROM v_fb1;
    IF v_mudou AND NOT coalesce(_enviar, false) THEN
      RAISE EXCEPTION 'explosao_muda_baixa: recarregue a pagina e confirme a mudanca' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- (700000 D6) em produto JA enviado o registro da baixa (mais abaixo, critico, fora de qualquer EXCEPTION WHEN OTHERS) SUBSTITUI este evento: um registro, nao dois. Produto nao enviado: igual a antes.
  IF NOT v_env THEN
    -- Auditoria: 1 evento por Salvar que mudou algum "a separar/a enviar" (quem, de, para; vazio = null). NUNCA derruba o Salvar (sem a foto de antes, nao grava o evento).
    BEGIN
      IF v_antes IS NOT NULL THEN
        v_depois := public._explosao_foto(_cad_id);
        SELECT jsonb_object_agg(ks.k, jsonb_build_object('de', v_antes -> ks.k, 'para', v_depois -> ks.k))
          INTO v_diff
          FROM (SELECT k FROM jsonb_object_keys(coalesce(v_antes, '{}'::jsonb) || coalesce(v_depois, '{}'::jsonb)) k) ks
         WHERE coalesce(v_antes -> ks.k, 'null'::jsonb) IS DISTINCT FROM coalesce(v_depois -> ks.k, 'null'::jsonb);
        PERFORM public._audit_evento_secao(v_modelo, v_tenant, 'Explosão', 'cad', v_diff);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
  IF _enviar THEN
    PERFORM public._explosao_exige_conferencia(_cad_id);  -- linha sem conferencia BLOQUEIA o envio (P0001; a txn inteira volta)
    v_baixa := public._baixar_estoque_tecido_corte_core(_cad_id);  -- mesma txn
    PERFORM public._explosao_exige_conferencia(_cad_id);  -- de novo: o core espera a trava corte_tenant e outro Salvar pode ter esvaziado uma linha nesse meio tempo (a txn inteira volta)
  END IF;
  IF v_env AND coalesce(_enviar, false) THEN
    -- (700000 D6) UM registro por Salvar confirmado em produto JA enviado: 'alterou_baixa' (mudou quantidade) ou 'refez_baixa' (so refez), com quem/quando, antes e depois. CRITICO e FORA de qualquer EXCEPTION WHEN OTHERS:
    -- se o registro falhar, a txn inteira volta e a baixa nao muda. O 1o envio (produto ainda nao enviado) nao ganha esta chamada: 'Enviou para PCP' ja sai do gatilho de cad.enviado_corte.
    PERFORM public._explosao_baixa_registrar(_cad_id, v_mudou, v_antes, public._explosao_foto(_cad_id), v_cor0);
  END IF;
  SELECT rev INTO v_rev FROM public.cad WHERE id = _cad_id;  -- rev final pos-bump
  RETURN jsonb_build_object('cad_id', _cad_id, 'rev', v_rev, 'deficit', COALESCE(v_baixa->'deficit', '[]'::jsonb),
                            'baixa', jsonb_build_object('refeita', coalesce(_enviar, false), 'mudou', v_mudou));
END; $function$
;

CREATE OR REPLACE FUNCTION public.baixar_estoque_tecido_corte(_cad_id uuid, _rev_base integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_r jsonb; v_tenant uuid; v_modelo uuid; v_env boolean; v_antes jsonb; v_cor0 jsonb;
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  -- CAD de outra loja: recusa ANTES de dizer qual linha esta sem conferencia (sem oraculo; mesma mensagem do _core)
  IF EXISTS (SELECT 1 FROM public.cad k WHERE k.id = _cad_id
                AND k.tenant_id IS DISTINCT FROM public.get_user_tenant_id() AND NOT public.is_super_admin()) THEN
    RAISE EXCEPTION 'Sem permissão para este CAD';
  END IF;
  -- (700000 D4) esta funcao SEMPRE refaz a baixa: a trava do corte da loja vem ANTES da versao do produto (a ordem do Reverter). So depois da checagem de loja (a chave nao serve de oraculo entre lojas).
  SELECT k.tenant_id, k.modelo_id INTO v_tenant, v_modelo FROM public.cad k WHERE k.id = _cad_id;
  -- (998000 D2) o 1o envio confere os obrigatorios lendo o card DEPOIS de pegar a chave do card, a MESMA do Salvar do Sheet (ordem: card -> corte da loja -> linha do produto; nunca a chave do card segurando a linha do produto).
  IF v_modelo IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || v_modelo::text));
  END IF;
  IF v_tenant IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('corte_tenant:' || v_tenant::text));
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);
  v_env := coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
  -- (998000 I-1) esta funcao tambem faz o 1o envio ao PCP: produto ainda nao enviado confere os obrigatorios (liga/desliga da loja), antes da conferencia das linhas e de qualquer gravacao; produto ja enviado so refaz a baixa e passa (como o Salvar), esta funcao nao e o botao Reenviar.
  IF NOT v_env THEN PERFORM public._obrig_exigir_envio(v_tenant, v_modelo); END IF;
  IF v_env THEN
    v_antes := public._explosao_foto(_cad_id);
    v_cor0 := public._explosao_baixa_conta(ARRAY[_cad_id]);
  END IF;
  PERFORM public._explosao_exige_conferencia(_cad_id);  -- linha sem conferencia BLOQUEIA o envio ao corte
  v_r := public._baixar_estoque_tecido_corte_core(_cad_id);
  PERFORM public._explosao_exige_conferencia(_cad_id);  -- de novo: o core espera a trava corte_tenant e outro Salvar pode ter esvaziado uma linha nesse meio tempo (a txn inteira volta)
  IF v_env THEN
    -- (700000 D6/D8) produto JA enviado: refazer a baixa por aqui tambem deixa o registro critico ('refez_baixa': nenhuma quantidade foi salva por esta funcao). Primeiro envio: sem registro, como no Salvar.
    PERFORM public._explosao_baixa_registrar(_cad_id, false, v_antes, public._explosao_foto(_cad_id), v_cor0);
  END IF;
  RETURN v_r;
END $function$
;

CREATE OR REPLACE FUNCTION public.enviar_explosao_pcp(_cad_id uuid, _variantes jsonb DEFAULT '[]'::jsonb, _aviamentos jsonb DEFAULT '[]'::jsonb, _etiquetas jsonb DEFAULT '[]'::jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v jsonb;
BEGIN
  PERFORM set_config('app.obrig_botao_pcp', '1', true);
  v := public.salvar_explosao(_cad_id, _variantes, _aviamentos, _etiquetas, _rev_base, true);
  PERFORM set_config('app.obrig_botao_pcp', '', true);
  RETURN v;
END
$function$;

-- helpers sem EXECUTE para ninguem de fora (invariante 9: os tres sao chamados so por RPC DEFINER)
REVOKE EXECUTE ON FUNCTION public._obrig_faltas_envio(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_exigir_envio(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_conferir_campos_envio(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
-- a RPC do botao: os mesmos grants de salvar_explosao
REVOKE ALL ON FUNCTION public.enviar_explosao_pcp(uuid, jsonb, jsonb, jsonb, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enviar_explosao_pcp(uuid, jsonb, jsonb, jsonb, integer) TO authenticated, service_role;

-- pos-condicao: md5 (texto), atributos e ACL
DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT x.sig, x.depois FROM (VALUES
      ('public.enviar_modelo_para_cad(uuid,text,text)', '96834db1d2ccac4afe2e12443a5671a7'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', '6f1fd43c1d407792a22af9fb28d84638'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '069cc4b03649e97e20bd7024d75aff33'),
      ('public._obrig_faltas_envio(uuid,uuid)', 'd77372ae2d9839f8354d3158f75204e2'),
      ('public._obrig_exigir_envio(uuid,uuid)', '083af30adbb35299abdccf2fa5668509'),
      ('public._obrig_conferir_campos_envio(uuid,uuid,text,text)', 'b60af0b232715aa1d6533d66b3683b9b'),
      ('public.enviar_explosao_pcp(uuid,jsonb,jsonb,jsonb,integer)', '5bca70bb3ba90c97f5fea5c616e4374d')
    ) AS x(sig, depois) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig998_pos: % nao ficou no texto da migration', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF has_function_privilege('anon', 'public.enviar_explosao_pcp(uuid,jsonb,jsonb,jsonb,integer)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.enviar_explosao_pcp(uuid,jsonb,jsonb,jsonb,integer)', 'EXECUTE')
     OR (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = to_regprocedure('public.enviar_explosao_pcp(uuid,jsonb,jsonb,jsonb,integer)')) THEN
    RAISE EXCEPTION 'obrig998_pos: enviar_explosao_pcp deve ser SECURITY INVOKER, com EXECUTE so para authenticated e service_role' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public._obrig_faltas_envio(uuid,uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._obrig_faltas_envio(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._obrig_exigir_envio(uuid,uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._obrig_exigir_envio(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._obrig_conferir_campos_envio(uuid,uuid,text,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._obrig_conferir_campos_envio(uuid,uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'obrig998_pos: os 3 helpers nao podem ter EXECUTE para anon nem authenticated' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
