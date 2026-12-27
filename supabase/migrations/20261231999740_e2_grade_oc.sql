-- E2: GRADE DO PRODUTO ACABADO/IMPORTADO <-> CARD EM MAO DUPLA (Deploy E, parte d) - Tarefa 4: OC -> produto -> card e reabrir o custo (Salvar dos itens da OC, vincular, reabrir o custo com T4-c5, e as rodadas de correcao: peso nunca muda pela OC, dados forjados falham fechado e reabrir o Lacrado aplica a grade da OC) (20261231999740).
-- GERADA por .superpowers/sdd/2026-12-26-grade-pa-pi/mig/gerar-e2.mjs (alvo 740) a partir do texto VIVO (pg_get_functiondef) da copia - NUNCA editar os corpos a mao (mude o gerador e gere de novo).
-- O QUE FAZ: 2 funcoes internas NOVAS (EXECUTE fechado) + 6 funcoes REDEFINIDAS (texto vivo + trocas exatas):
--   novas: _grade_comprado_item_foto, _grade_comprado_oc_para_produto.
--   OC -> produto -> card: o Salvar dos itens da OC (PA e PI, `_salvar_oc_*_itens_core`) passa a travar card e produto pela ordem unica (OC, card, CAD, card, produto) logo depois do cabecalho e, para cada item TOCADO com produto
--     (pedida, quantidade total, proporcao, cores ou produto diferentes do gravado; item novo digitado com produto conta; item nascido de Adicionar produto nao), levar a grade do pedido ao PRODUTO (proporcao, quantidade total e cores:
--     cor nova vira variante sem SKU (com o peso do item ou 0; chave 'Pesos' na Auditoria), cor trocada troca, cor tirada sai; o peso de cor que o produto ja tem NUNCA muda pela OC, T4-c4b) e, por ele, ao CARD e a Explosao, com 1 evento na Auditoria (motivo 'Grade espelhada da OC <numero>').
--     Fora da proporcao recusa P0001 'grade_fora_proporcao' (nada grava); cor travada pela Integracao recusa 42501 'integracao_travado: variantes' (antes do custo fechado); card com custo fechado: o pedido salva e a grade NAO chega ao produto nem ao card;
--     item recebido ou sem produto: nada. Item nao tocado nao e processado (divergencia antiga fica para o acerto da ida). Falha fechada em numero de cor invalido (P0001 'grade_linhas_invalidas').
--   Vincular (PA e PI, `_vincular_oc_*_core`): le o card do produto sem trava, trava o cabecalho da OC e depois card e produto pela ordem unica, le o vinculo de novo; ao VINCULAR um item avulso a grade do pedido vai para o produto e o card
--     (fora da proporcao recusa o vinculo; custo fechado, recebido ou item sem cores vinculam sem aplicar). Desvincular e 'Tirar da OC' nao chamam: o produto volta a livre com a grade que tinha.
--   Reabrir o custo (`_reabrir_custo_core`): card comprado da loja cujo produto tem item de OC trava cabecalho da OC -> card -> CAD -> produto antes do FOR UPDATE; se o custo ESTAVA fechado, depois de reabrir a grade do pedido vai
--     para o produto e o card (inclui o item recebido; a grade real nunca e tocada; motivo '... (custo reaberto)'). T4-c5: nunca falha por causa da grade da OC: card lacrado pula (grade_oc.pulou = lacrado); recusa de negocio do espelho
--     (fora da proporcao, grupo diferente, cor travada pela Integracao, loja diferente...) e desfeita so ela, o custo reabre e o retorno traz grade_oc.motivo + 1 aviso na Auditoria; conflito de versao, deadlock e permissao sobem. Sem OC, card interno ou custo ja aberto: igual a antes.
--   Reabrir o Lacrado (`_reabrir_lacrado_core`, 470000; T4-p3): card comprado da loja cujo produto tem item de OC trava cabecalho da OC -> card -> CAD -> produto ANTES dos advisories de hoje; se o lacre ESTAVA fechado e o custo esta aberto,
--     depois de abrir o lacre a grade do pedido (que o lacre congelou) vai para o produto e o card (motivo '... (lacre reaberto)'), com a MESMA regra de recusa do reabrir custo (grade_oc.motivo + 1 aviso com o autor; conflito, deadlock e permissao sobem).
--     Lacre ja aberto, custo fechado, card interno ou sem OC: igual a antes.
-- TRAVAS / JANELA: so CREATE OR REPLACE FUNCTION (sem trava de tabela). Qualquer horario; banco ANTES do site. Aceita cada funcao redefinida no ANTES ou no DEPOIS (idempotente).
-- VOLTA: supabase/rollback/20261231999740_e2_grade_oc_down.sql (FREIO: devolve os 6 textos de ANTES; as novas ficam inertes) e supabase/rollback/20261231999740_e2_grade_oc_down_drop.sql (apaga as novas; exige SET app.confirmo_apagar_e2_grade='sim'). LIFO: antes da 999730_down, da 999720_down e da 999710_down
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public._salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)
--     ANTES  b7965b2e1bc88602b6a0599bb7d590eb
--     DEPOIS 1b665d371106aaeb574364cb8e8d5397
--   public._salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)
--     ANTES  bb1b85d5e55e15bf62468f83ef6396c8
--     DEPOIS 83deb9b5974778bde7aa834317fcb12d
--   public._vincular_oc_p_acabado_core(uuid,uuid)
--     ANTES  68df0a0954571d756a62f3e3c570893b
--     DEPOIS da612d20909589fc28b17a9a3db10e58
--   public._vincular_oc_importado_core(uuid,uuid)
--     ANTES  191ea33250d7de6b3b9fc7610c356af6
--     DEPOIS 64210d182ed3bd7dd911a8cd37ac7337
--   public._reabrir_custo_core(uuid)
--     ANTES  49246c02994ba431499e1a59e2a7ef5d
--     DEPOIS 2196c9f51c9a952ac090efb2afdac39b
--   public._reabrir_lacrado_core(uuid)
--     ANTES  f2264de02d78e2f97f0bde818ef93ba2
--     DEPOIS 1f5ffa44ac136670135e0aabc77716bd
--   public._grade_comprado_item_foto(jsonb,jsonb,jsonb,integer)   NOVA cf597db25b1ef389e88c6a3696430953
--   public._grade_comprado_oc_para_produto(text,uuid,text,boolean)   NOVA 223211bef9699d6afc3d2e229e908a12
-- =======================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  f record;
  v text;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_produto_do_card(uuid)', 'fb670e69d4b8a7079b936f185d25486a'),
      ('public._grade_comprado_dono(text,uuid)', '03b53cc325a82bf94da070af5671e03c'),
      ('public._grade_comprado_canon(jsonb)', 'b1c2a7b7b49f1c7a941891ac90952ecf'),
      ('public._grade_comprado_prop_canon(jsonb)', '838f25850400f0ea7c4d94a02ff1abf2'),
      ('public._grade_comprado_confere(uuid,jsonb,jsonb)', 'cba41b826c1d5519f3c86dcfe2c94ecc'),
      ('public._grade_comprado_linhas_do_produto(text,uuid)', '37ca44a6ed631d7598e4f21dfca7d119'),
      ('public._grade_comprado_travar(uuid[],text,uuid[])', '94c7861e896800225a44483c124ff6ba'),
      ('public._grade_comprado_explosao_difere(uuid)', '2cde629e74fe8d25b60e4ed52dda5241'),
      ('public._grade_comprado_diff(jsonb,jsonb)', 'f41be9c8af4c7209661a60226446bfe0'),
      ('public._grade_comprado_explosao(uuid,boolean)', '0e06df5333b68377e205775fa483e816'),
      ('public._grade_comprado_produto_foto(text,uuid)', 'def694a70e25f99b725d0b0aed52456f'),
      ('public._grade_comprado_exige_livre(text,uuid)', '29d0737fedaa4351c6fd3eed26edb36e'),
      ('public._grade_comprado_produto_para_card(text,uuid,text)', 'fd1b674f89ded2afbb654f0dae6990ce'),
      ('public._grade_comprado_foto_card(uuid)', 'f7af90656d38a82c34c4bbd13edebf6f'),
      ('public._grade_comprado_estado_card(uuid)', '04929fd020a551c9c232596734d2f885'),
      ('public._grade_comprado_travar_card(uuid)', 'e091c270bb729a698c24cde9974e579f'),
      ('public._grade_comprado_card_para_produto(uuid,jsonb,text,boolean)', '7fa5019d199f99eebf0016539469293e')) AS t(sig, md5) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9974_dep: % com md5 inesperado (%) - aplique antes a 999710', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public._e1_grade_gravar(uuid,jsonb,jsonb,text)') IS NULL OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'e2g9974_dep: gravacao unica da grade ou registro de auditoria ausente' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public._salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)', 'b7965b2e1bc88602b6a0599bb7d590eb', '1b665d371106aaeb574364cb8e8d5397'),
      ('public._salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)', 'bb1b85d5e55e15bf62468f83ef6396c8', '83deb9b5974778bde7aa834317fcb12d'),
      ('public._vincular_oc_p_acabado_core(uuid,uuid)', '68df0a0954571d756a62f3e3c570893b', 'da612d20909589fc28b17a9a3db10e58'),
      ('public._vincular_oc_importado_core(uuid,uuid)', '191ea33250d7de6b3b9fc7610c356af6', '64210d182ed3bd7dd911a8cd37ac7337'),
      ('public._reabrir_custo_core(uuid)', '49246c02994ba431499e1a59e2a7ef5d', '2196c9f51c9a952ac090efb2afdac39b'),
      ('public._reabrir_lacrado_core(uuid)', 'f2264de02d78e2f97f0bde818ef93ba2', '1f5ffa44ac136670135e0aabc77716bd')) AS t(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS NULL OR v NOT IN (f.antes, f.depois) THEN
      RAISE EXCEPTION 'e2g9974_fn: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_item_foto(jsonb,jsonb,jsonb,integer)', 'cf597db25b1ef389e88c6a3696430953'),
      ('public._grade_comprado_oc_para_produto(text,uuid,text,boolean)', '223211bef9699d6afc3d2e229e908a12')) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION 'e2g9974_nova: % ja existe com texto inesperado (md5 %)', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- a ACL das funcoes redefinidas (wrappers com EXECUTE para authenticated; nucleos sem) tem de sair igual: foto de antes
  PERFORM set_config('e2g9974.acl', coalesce((SELECT string_agg(x.sig || '=' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(x.sig)), ''), E'\n' ORDER BY x.sig)
         FROM (VALUES
      ('public._salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)'),
      ('public._salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)'),
      ('public._vincular_oc_p_acabado_core(uuid,uuid)'),
      ('public._vincular_oc_importado_core(uuid,uuid)'),
      ('public._reabrir_custo_core(uuid)'),
      ('public._reabrir_lacrado_core(uuid)')) AS x(sig)), ''), true);
END
$guarda$;

CREATE OR REPLACE FUNCTION public._grade_comprado_item_foto(_prop jsonb, _grade jsonb, _variantes jsonb, _qtd integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- retrato CANONICO do que o item da OC diz da grade (proporcao canonica, quantidade total, pedida por cor sem celula zerada, cores como ordem/cor/apelido/peso): dois retratos iguais = o item nao foi tocado (formato, ordem das chaves e celula zerada nao contam)
  RETURN jsonb_build_object(
    'prop', public._grade_comprado_prop_canon(_prop),
    'qtd', coalesce(_qtd, 0),
    'pedida', coalesce((SELECT jsonb_object_agg(o.key, o.g) FROM (SELECT k.key, public._grade_comprado_canon(k.value) AS g FROM jsonb_each(public._pa_grade_pedida_only(coalesce(_grade, '{}'::jsonb))) k) o WHERE o.g <> '{}'::jsonb), '{}'::jsonb),
    'cores', coalesce((SELECT jsonb_agg(q.e ORDER BY q.e::text)
                         FROM (SELECT jsonb_build_array(x.value ->> 'ordem', x.value ->> 'cor_id', x.value ->> 'cor_apelido_id', coalesce(x.value -> 'peso', '0'::jsonb)) AS e
                                 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_variantes) = 'array' THEN _variantes ELSE '[]'::jsonb END) x) q), '[]'::jsonb));
END
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_oc_para_produto(_familia text, _item_id uuid, _motivo text, _inclui_recebido boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_prod uuid;
  v_status text;
  v_it_tenant uuid;
  v_grupo uuid;
  v_prop jsonb;
  v_grade jsonb;
  v_var jsonb;
  v_qtd_it integer;
  v_dono jsonb;
  v_pedida jsonb;
  v_lin jsonb;
  v_q jsonb;
  v_modelo uuid;
  v_ptenant uuid;
  v_pgrupo uuid;
  v_pprop jsonb;
  v_qtd0 integer;
  v_qtd1 integer;
  v_esp uuid[];
  v_novo uuid[];
  v_foto jsonb;
  v_antes jsonb;
  v_depois jsonb;
  v_diff jsonb;
  v_cores text;
  v_sil text;
  v_tab text;
  v_pc jsonb;
  v_nprop jsonb;
  v_ac boolean;
  v_mudou boolean := false;
  v_card jsonb;
  v_qv integer;
  v_soma numeric;
  v_pesos text;
  r record;
BEGIN
  -- a grade do PEDIDO (item da OC) manda no produto e, por ele, no card: proporcao e quantidade total do produto, as cores (variantes casadas por ordem: cor, apelido, quantidade = soma da pedida da cor; o peso da cor que o produto ja tem NUNCA muda;
  -- cor nova nasce com o peso do item (ou 0) e distribuicao vazia; cor que nao esta no item sai) e depois o card (grade e Explosao) pelo espelho do produto. Quem chama ja travou card e produto (ordem unica) e decidiu se o item foi tocado.
  -- Devolve {aplicou, pulou}: pulou = sem_produto | recebido | custo_fechado | nulo. Ordem: item (1) -> proporcao (2) -> cores travadas pela Integracao (4) -> custo fechado (3) -> produto (5) -> card (6)
  IF _familia IS DISTINCT FROM 'pa' AND _familia IS DISTINCT FROM 'pi' THEN
    RAISE EXCEPTION 'grade_comprado_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  IF _familia = 'pa' THEN
    SELECT it.produto_acabado_id, it.status, it.tenant_id, it.grupo_id, it.grade_proporcao, it.grade_detalhe, it.variantes, it.qtd_total
      INTO v_prod, v_status, v_it_tenant, v_grupo, v_prop, v_grade, v_var, v_qtd_it FROM public.ocs_p_acabado_itens it WHERE it.id = _item_id;
  ELSE
    SELECT it.produto_importado_id, it.status, it.tenant_id, it.grupo_id, it.grade_proporcao, it.grade_detalhe, it.variantes, it.qtd_total
      INTO v_prod, v_status, v_it_tenant, v_grupo, v_prop, v_grade, v_var, v_qtd_it FROM public.ocs_importado_itens it WHERE it.id = _item_id;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: item' USING ERRCODE = 'P0002';
  END IF;
  IF auth.uid() IS NOT NULL AND v_it_tenant IS DISTINCT FROM public.get_user_tenant_id() THEN
    RAISE EXCEPTION 'grade_comprado_sem_posse: item fora da loja' USING ERRCODE = '42501';
  END IF;
  -- (1) item sem produto, ou recebido (a grade real manda; so o acerto da reabertura do custo inclui o recebido)
  IF v_prod IS NULL THEN
    RETURN jsonb_build_object('aplicou', false, 'pulou', 'sem_produto');
  END IF;
  IF v_status = 'recebido' AND NOT coalesce(_inclui_recebido, false) THEN
    RETURN jsonb_build_object('aplicou', false, 'pulou', 'recebido');
  END IF;
  -- o produto (loja e grupo): lido antes das conferencias
  IF _familia = 'pa' THEN
    SELECT p.modelo_id, p.tenant_id, p.grupo_id, p.grade_proporcao, p.qtd_total INTO v_modelo, v_ptenant, v_pgrupo, v_pprop, v_qtd0 FROM public.produtos_acabados p WHERE p.id = v_prod;
    v_tab := 'produtos_acabados';
  ELSE
    SELECT p.modelo_id, p.tenant_id, p.grupo_id, p.grade_proporcao, p.qtd_total INTO v_modelo, v_ptenant, v_pgrupo, v_pprop, v_qtd0 FROM public.produtos_importados p WHERE p.id = v_prod;
    v_tab := 'produtos_importados';
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
  END IF;
  IF v_ptenant IS DISTINCT FROM v_it_tenant THEN
    RAISE EXCEPTION 'grade_comprado_sem_posse: produto fora da loja do pedido' USING ERRCODE = '42501';
  END IF;
  -- quem manda na grade, lido UMA vez: com a grade REAL (recebimento ou controle de qualidade confirmado) o pedido nao grava nada; so o acerto da reabertura do custo (_inclui_recebido) aplica, e a real nunca e tocada
  v_dono := public._grade_comprado_dono(_familia, v_prod);
  IF (v_dono ->> 'estado') = 'real' AND NOT coalesce(_inclui_recebido, false) THEN
    RETURN jsonb_build_object('aplicou', false, 'pulou', 'real');
  END IF;
  -- o grupo do pedido, se informado, tem de ser o do produto (a proporcao vale para o grupo do produto: acessorio guarda "UN"); item sem grupo (digitado a mao) vale o do produto
  IF v_grupo IS NOT NULL AND v_grupo IS DISTINCT FROM v_pgrupo THEN
    RAISE EXCEPTION 'grade_grupo_diferente: o grupo do pedido difere do grupo do produto' USING ERRCODE = 'P0001';
  END IF;
  -- (2) a pedida por cor confere com a proporcao do item e o grupo do PRODUTO; numero de cor so inteiro puro (falha fechada, antes de qualquer conta)
  v_pedida := public._pa_grade_pedida_only(coalesce(v_grade, '{}'::jsonb));
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(v_pedida) k WHERE k !~ '^[0-9]{1,9}$') THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: numero de cor do pedido invalido' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) <> count(DISTINCT k::integer) FROM jsonb_object_keys(v_pedida) k) THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: cor repetida no pedido' USING ERRCODE = 'P0001';
  END IF;
  v_lin := coalesce((SELECT jsonb_agg(jsonb_build_object('variante_numero', k.key::integer, 'grades', public._grade_comprado_canon(k.value)) ORDER BY k.key::integer) FROM jsonb_each(v_pedida) k), '[]'::jsonb);
  v_var := CASE WHEN jsonb_typeof(v_var) = 'array' THEN v_var ELSE '[]'::jsonb END;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e WHERE jsonb_typeof(e) <> 'object' OR coalesce(e ->> 'ordem', '') !~ '^[0-9]{1,9}$') THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: cada cor do pedido precisa de ordem inteira' USING ERRCODE = 'P0001';
  END IF;
  -- T4-m1: cor e apelido do pedido, quando vierem, so valem como identificador (uuid) em texto canonico; falha FECHADA aqui, antes de qualquer conversao (a Integracao, a loja e a gravacao convertem) e antes do custo fechado
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e
              WHERE nullif(e ->> 'cor_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 OR nullif(e ->> 'cor_apelido_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: cor ou apelido do pedido nao e um identificador valido' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(v_var) = 0 THEN
    -- item sem nenhuma cor (inclusive o legado com pedida e sem cores): nao ha grade a espelhar; apagar as cores do produto por um item em branco seria perder dado
    RETURN jsonb_build_object('aplicou', false, 'pulou', NULL::text);
  END IF;
  IF (SELECT count(*) <> count(DISTINCT (e ->> 'ordem')::integer) FROM jsonb_array_elements(v_var) e) THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: ordem de cor repetida' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT (l ->> 'variante_numero')::integer AS vn FROM jsonb_array_elements(v_lin) l WHERE public._grade_comprado_canon(l -> 'grades') <> '{}'::jsonb ORDER BY 1 LOOP
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e WHERE (e ->> 'ordem')::integer = r.vn) THEN
      RAISE EXCEPTION 'grade_cor_sem_variante: v%', r.vn USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- a quantidade total do item tem de ser a soma da pedida (o Salvar da OC deixa passar total 0 com pedida): recusa antes de qualquer gravacao
  -- T4-m1: soma em numeric e teto do inteiro ANTES do ::integer (pedida enorme gravada por chamada direta nao pode virar 22003 fora da lista de recusas); falha fechada
  v_soma := coalesce((SELECT sum((g.value #>> '{}')::numeric) FROM jsonb_array_elements(v_lin) l, jsonb_each(l -> 'grades') g), 0);
  IF v_soma < 0 OR v_soma > 2147483647 THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: quantidade pedida fora do limite' USING ERRCODE = 'P0001';
  END IF;
  v_qtd1 := v_soma::integer;
  IF v_qtd_it IS DISTINCT FROM v_qtd1 THEN
    RAISE EXCEPTION 'grade_total_invalido: o total do pedido difere da soma da pedida' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._grade_comprado_confere(v_pgrupo, v_prop, v_lin);
  -- (4) cores diferentes das que a Integracao travou (card integravel/integrado): recusa AQUI, com o motivo certo, e nao so no COMMIT (a trava das variantes e adiada); mesma comparacao dela
  IF v_modelo IS NOT NULL THEN
    SELECT ip.variantes_chaves INTO v_esp FROM public.integracao_produtos ip
     WHERE ip.modelo_id = v_modelo AND ip.tenant_id = v_ptenant AND ip.estado IN ('integravel', 'integrado');
    IF FOUND AND v_esp IS NOT NULL THEN
      v_novo := ARRAY(SELECT DISTINCT public._sku_variante_key(nullif(e ->> 'cor_id', '')::uuid, nullif(e ->> 'cor_apelido_id', '')::uuid) FROM jsonb_array_elements(v_var) e ORDER BY 1);
      IF v_novo IS DISTINCT FROM v_esp THEN
        RAISE EXCEPTION 'integracao_travado: variantes' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  -- (3) custo fechado: a grade fica travada; o pedido segue editavel mas a grade dele nao chega ao produto nem ao card (a reabertura do custo aplica); sem erro e sem gravar
  IF coalesce((v_dono ->> 'custo_fechado')::boolean, false) THEN
    RETURN jsonb_build_object('aplicou', false, 'pulou', 'custo_fechado');
  END IF;
  -- cor e apelido do pedido so valem se forem da loja do produto (nada de cor de outra loja gravada em variante)
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e
              WHERE (nullif(e ->> 'cor_id', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cores c WHERE c.id = (e ->> 'cor_id')::uuid AND c.tenant_id = v_ptenant))
                 OR (nullif(e ->> 'cor_apelido_id', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cores_apelido ap WHERE ap.id = (e ->> 'cor_apelido_id')::uuid AND ap.tenant_id = v_ptenant))) THEN
    RAISE EXCEPTION 'loja_diferente: cor do pedido e de outra loja' USING ERRCODE = 'P0001';
  END IF;
  -- (5) o produto: proporcao e quantidade total (UM UPDATE) e as cores
  v_foto := public._grade_comprado_produto_foto(_familia, v_prod);
  v_pc := public._grade_comprado_prop_canon(v_pprop);
  v_nprop := public._grade_comprado_prop_canon(v_prop);
  v_ac := public._grupo_eh_acessorio(v_pgrupo);
  -- grade de antes e de agora por cor (so para a Auditoria): {ordem: {g: grade por tamanho}}
  SELECT coalesce(jsonb_object_agg(x.ordem::text, jsonb_build_object('g', x.g)), '{}'::jsonb) INTO v_antes
    FROM (SELECT pv.ordem, public._grade_comprado_canon(public._pa_grade_variante(v_pgrupo, v_pc, pv.qtd)) AS g
            FROM (SELECT a.ordem, a.qtd FROM public.produto_acabado_variantes a WHERE _familia = 'pa' AND a.produto_acabado_id = v_prod
                  UNION ALL
                  SELECT b.ordem, b.qtd FROM public.produto_importado_variantes b WHERE _familia = 'pi' AND b.produto_importado_id = v_prod) pv
           WHERE pv.qtd > 0 AND (v_ac OR v_pc <> '{}'::jsonb)) x
   WHERE x.g <> '{}'::jsonb;
  v_depois := coalesce((SELECT jsonb_object_agg(l ->> 'variante_numero', jsonb_build_object('g', l -> 'grades')) FROM jsonb_array_elements(v_lin) l WHERE public._grade_comprado_canon(l -> 'grades') <> '{}'::jsonb), '{}'::jsonb);
  v_q := coalesce((SELECT jsonb_object_agg(l ->> 'variante_numero', (SELECT coalesce(sum((g.value #>> '{}')::numeric), 0) FROM jsonb_each(l -> 'grades') g)) FROM jsonb_array_elements(v_lin) l), '{}'::jsonb);
  FOR r IN SELECT (e ->> 'ordem')::integer AS ordem, nullif(e ->> 'cor_id', '')::uuid AS cor, nullif(e ->> 'cor_apelido_id', '')::uuid AS ap,
                  CASE WHEN (e ->> 'peso') ~ '^[0-9]{1,6}([.][0-9]{1,2})?$' THEN CASE WHEN (e ->> 'peso')::numeric > 0 THEN (e ->> 'peso')::numeric END END AS peso
             FROM jsonb_array_elements(v_var) e ORDER BY 1 LOOP
    v_qv := coalesce((v_q ->> r.ordem::text)::numeric, 0)::integer;
    -- T4-c4b: o peso de uma cor que o produto JA tem (casada por ordem) NUNCA muda pela OC; so a cor NOVA nasce com o peso do item (ou 0) e entra na lista de pesos da Auditoria (nome da cor so da loja do produto)
    IF NOT EXISTS (SELECT 1 FROM public.produto_acabado_variantes z WHERE _familia = 'pa' AND z.produto_acabado_id = v_prod AND z.ordem = r.ordem
                   UNION ALL
                   SELECT 1 FROM public.produto_importado_variantes z WHERE _familia = 'pi' AND z.produto_importado_id = v_prod AND z.ordem = r.ordem) THEN
      v_pesos := coalesce(v_pesos || '; ', '') || 'v' || r.ordem || coalesce(' ' || (SELECT nullif(concat_ws('/', c.nome, ap.nome), '')
                                                                                  FROM (SELECT 1) z LEFT JOIN public.cores c ON c.id = r.cor AND c.tenant_id = v_ptenant
                                                                                                    LEFT JOIN public.cores_apelido ap ON ap.id = r.ap AND ap.tenant_id = v_ptenant), '') || ': ' || coalesce(r.peso, 0)::text;
    END IF;
    IF _familia = 'pa' THEN
      IF EXISTS (SELECT 1 FROM public.produto_acabado_variantes pv WHERE pv.produto_acabado_id = v_prod AND pv.ordem = r.ordem) THEN
        UPDATE public.produto_acabado_variantes pv SET cor_id = r.cor, cor_apelido_id = r.ap, qtd = v_qv
         WHERE pv.produto_acabado_id = v_prod AND pv.ordem = r.ordem
           AND (pv.cor_id, pv.cor_apelido_id, pv.qtd) IS DISTINCT FROM (r.cor, r.ap, v_qv);
      ELSE
        INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao)
        VALUES (v_ptenant, v_prod, r.ordem, r.cor, r.ap, coalesce(r.peso, 0), v_qv, '{}'::jsonb);
      END IF;
    ELSE
      IF EXISTS (SELECT 1 FROM public.produto_importado_variantes pv WHERE pv.produto_importado_id = v_prod AND pv.ordem = r.ordem) THEN
        UPDATE public.produto_importado_variantes pv SET cor_id = r.cor, cor_apelido_id = r.ap, qtd = v_qv
         WHERE pv.produto_importado_id = v_prod AND pv.ordem = r.ordem
           AND (pv.cor_id, pv.cor_apelido_id, pv.qtd) IS DISTINCT FROM (r.cor, r.ap, v_qv);
      ELSE
        INSERT INTO public.produto_importado_variantes (tenant_id, produto_importado_id, ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao)
        VALUES (v_ptenant, v_prod, r.ordem, r.cor, r.ap, coalesce(r.peso, 0), v_qv, '{}'::jsonb);
      END IF;
    END IF;
  END LOOP;
  -- a cor que nao esta no item sai
  IF _familia = 'pa' THEN
    DELETE FROM public.produto_acabado_variantes pv WHERE pv.produto_acabado_id = v_prod AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e WHERE (e ->> 'ordem')::integer = pv.ordem);
  ELSE
    DELETE FROM public.produto_importado_variantes pv WHERE pv.produto_importado_id = v_prod AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e WHERE (e ->> 'ordem')::integer = pv.ordem);
  END IF;
  -- UM so UPDATE do produto (o registro automatico dele fica calado so em volta; o evento proprio abaixo leva o autor)
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN v_tab ELSE v_sil || ',' || v_tab END, true);
  IF _familia = 'pa' THEN
    UPDATE public.produtos_acabados SET grade_proporcao = coalesce(v_prop, '{}'::jsonb), qtd_total = v_qtd1, updated_at = now()
     WHERE id = v_prod AND (grade_proporcao IS DISTINCT FROM coalesce(v_prop, '{}'::jsonb) OR qtd_total IS DISTINCT FROM v_qtd1);
  ELSE
    UPDATE public.produtos_importados SET grade_proporcao = coalesce(v_prop, '{}'::jsonb), qtd_total = v_qtd1, updated_at = now()
     WHERE id = v_prod AND (grade_proporcao IS DISTINCT FROM coalesce(v_prop, '{}'::jsonb) OR qtd_total IS DISTINCT FROM v_qtd1);
  END IF;
  PERFORM set_config('app.audit_silencio', v_sil, true);
  v_mudou := public._grade_comprado_produto_foto(_familia, v_prod) IS DISTINCT FROM v_foto;
  IF v_mudou THEN
    IF _familia = 'pa' THEN
      PERFORM public._pa_recomputar_precos_modelo(v_prod);
    ELSE
      PERFORM public._imp_recomputar_precos_modelo(v_prod);
    END IF;
    -- Auditoria: autor e hora pelo registro da casa; chaves 'Grade v<n> <tamanho>' (quantidade de grade nao e dado de custo), a quantidade total, a proporcao e o nome das cores que mudaram (so cor e apelido da MESMA loja do produto)
    v_diff := public._grade_comprado_diff(v_antes, v_depois);
    IF v_qtd0 IS DISTINCT FROM v_qtd1 THEN
      v_diff := v_diff || jsonb_build_object('qtd_total', jsonb_build_object('de', v_qtd0, 'para', v_qtd1));
    END IF;
    IF v_pc IS DISTINCT FROM v_nprop THEN
      v_diff := v_diff || jsonb_build_object('Proporcao', jsonb_build_object('de', regexp_replace(v_pc::text, '[^ -~]', '?', 'g'), 'para', regexp_replace(v_nprop::text, '[^ -~]', '?', 'g')));
    END IF;
    SELECT string_agg('v' || d.vn || coalesce(' ' || n.nome, '') || CASE WHEN n.vn IS NULL THEN ' (saiu)' ELSE '' END, '; ' ORDER BY d.vn) INTO v_cores
      FROM (SELECT DISTINCT (substring(k from '^Grade v([0-9]+) '))::integer AS vn FROM jsonb_object_keys(v_diff) k WHERE k ~ '^Grade v[0-9]+ '
            UNION
            SELECT (a.e ->> 0)::integer FROM jsonb_array_elements(coalesce(v_foto -> 'variantes', '[]'::jsonb)) a(e)
             WHERE (a.e ->> 0)::integer NOT IN (SELECT ((v.e ->> 0))::integer FROM jsonb_array_elements(public._grade_comprado_produto_foto(_familia, v_prod) -> 'variantes') v(e)
                                                 WHERE (v.e ->> 1) IS NOT DISTINCT FROM (a.e ->> 1) AND (v.e ->> 2) IS NOT DISTINCT FROM (a.e ->> 2))
            UNION
            SELECT (v.e ->> 0)::integer FROM jsonb_array_elements(public._grade_comprado_produto_foto(_familia, v_prod) -> 'variantes') v(e)
             WHERE (v.e ->> 0)::integer NOT IN (SELECT (a.e ->> 0)::integer FROM jsonb_array_elements(coalesce(v_foto -> 'variantes', '[]'::jsonb)) a(e)
                                                 WHERE (v.e ->> 1) IS NOT DISTINCT FROM (a.e ->> 1) AND (v.e ->> 2) IS NOT DISTINCT FROM (a.e ->> 2))) d
      LEFT JOIN LATERAL (
        SELECT q.vn, nullif(concat_ws('/', c.nome, ap.nome), '') AS nome
          FROM (SELECT pv.ordem AS vn, pv.cor_id, pv.cor_apelido_id FROM public.produto_acabado_variantes pv WHERE _familia = 'pa' AND pv.produto_acabado_id = v_prod AND pv.ordem = d.vn
                UNION ALL
                SELECT pv.ordem, pv.cor_id, pv.cor_apelido_id FROM public.produto_importado_variantes pv WHERE _familia = 'pi' AND pv.produto_importado_id = v_prod AND pv.ordem = d.vn) q
          LEFT JOIN public.cores c ON c.id = q.cor_id AND c.tenant_id = v_ptenant
          LEFT JOIN public.cores_apelido ap ON ap.id = q.cor_apelido_id AND ap.tenant_id = v_ptenant) n ON true;
    IF v_cores IS NOT NULL THEN
      v_diff := v_diff || jsonb_build_object('Cores', jsonb_build_object('para', v_cores));
    END IF;
    -- T4-c4b: chave de TEXTO (nao some para quem nao ve custo) com o peso de cada cor NOVA; o peso de cor que ja existia nao muda pela OC e por isso nao aparece
    IF v_pesos IS NOT NULL THEN
      v_diff := v_diff || jsonb_build_object('Pesos', jsonb_build_object('para', v_pesos));
    END IF;
    IF v_diff <> '{}'::jsonb THEN
      PERFORM public._audit_acao('editou', CASE WHEN _familia = 'pa' THEN 'Produto Acabado' ELSE 'Produto Importado' END, v_tab, v_prod, v_ptenant,
                                 coalesce(nullif(btrim(_motivo), ''), 'Grade espelhada da OC'), v_diff);
    END IF;
  END IF;
  -- (6) o card (grade e Explosao) acompanha o produto; a foto de antes serve para nomear a cor que saiu (a chamada consome e limpa)
  PERFORM set_config('app.e2g_foto_antes', v_foto::text, true);
  v_card := public._grade_comprado_produto_para_card(_familia, v_prod, _motivo);
  RETURN jsonb_build_object('aplicou', v_mudou OR coalesce((v_card ->> 'mudou')::boolean, false), 'pulou', NULL::text);
END
$function$;

CREATE OR REPLACE FUNCTION public._salvar_oc_p_acabado_itens_core(_id uuid, _dados jsonb, _itens jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_oc_id uuid;
  v_status text;
  v_rev int;
  it jsonb;
  v_item_id uuid;
  v_ids_mantidos uuid[] := ARRAY[]::uuid[];
  v_ordem int := 0;
  v_prod_id uuid;
  v_montado jsonb;
  v_mot text[];
  v_empresa uuid;
  v_oc_status text;
  v_atual record;
  v_bruto numeric; v_vtd numeric; v_vur numeric;
  v_qtd int; v_vu numeric; v_dp numeric;
  v_soma_pedida numeric; v_tem_neg boolean;
  v_sig text; v_itens_sigla jsonb;
  v_resp uuid;
  v_e2_prods uuid[];    -- [e2 grade] produtos do pedido (itens gravados + payload) desta loja
  v_e2_cards uuid[];    -- [e2 grade] cards desses produtos
  v_e2_cards2 uuid[];   -- [e2 grade] os mesmos, lidos de novo depois da trava
  v_e2_num text;        -- [e2 grade] numero da OC (motivo da Auditoria)
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant' USING ERRCODE = '42501';
  END IF;

  IF _id IS NULL THEN
    -- OC avulsa nova (tela "Novo pedido"): numero pelo helper, cabecalho em branco (produtos vem nos itens).
    v_empresa := nullif(_dados->>'empresa_id','')::uuid;
    v_sig := public._oc_lote_sigla(v_empresa, '[]'::jsonb);
    INSERT INTO public.ocs_p_acabado (
      tenant_id, numero, nome_produto, empresa_id, representante_id,
      data_pedido, data_prevista, prazo_pagamento, parcelas_entrega, data_nota_entrada, anexo_pedido_url,
      qtd_total, valor_bruto, valor_total_desconto, valor_unitario_real
    ) VALUES (
      v_tenant, coalesce(nullif(btrim(_dados->>'numero'),''), public._oc_numero_proximo('ocs_p_acabado', v_tenant, v_sig)), NULL, v_empresa, nullif(_dados->>'representante_id','')::uuid,
      coalesce(nullif(_dados->>'data_pedido','')::date, current_date), nullif(_dados->>'data_prevista','')::date,
      coalesce(nullif(_dados->>'prazo_pagamento',''), '30'), coalesce(nullif(_dados->>'parcelas_entrega','')::int, 1),
      nullif(_dados->>'data_nota_entrada','')::date, _dados->>'anexo_pedido_url', 0, 0, 0, 0
    ) RETURNING id INTO v_oc_id;
  ELSE
    -- trava otimista + cabecalho FOR UPDATE (ordem unica de travas)
    SELECT rev, status INTO v_rev, v_oc_status FROM public.ocs_p_acabado WHERE id = _id AND tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: oc' USING ERRCODE = 'P0002'; END IF;
    IF _rev_base IS NOT NULL AND v_rev IS DISTINCT FROM _rev_base THEN
      RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
    END IF;
    v_oc_id := _id;
    UPDATE public.ocs_p_acabado SET
      numero = coalesce(nullif(btrim(_dados->>'numero'),''), numero),
      empresa_id = nullif(_dados->>'empresa_id','')::uuid,
      representante_id = nullif(_dados->>'representante_id','')::uuid,
      data_pedido = coalesce(nullif(_dados->>'data_pedido','')::date, data_pedido),
      data_prevista = nullif(_dados->>'data_prevista','')::date,
      prazo_pagamento = coalesce(nullif(_dados->>'prazo_pagamento',''), prazo_pagamento),
      parcelas_entrega = coalesce(nullif(_dados->>'parcelas_entrega','')::int, parcelas_entrega),
      anexo_pedido_url = _dados->>'anexo_pedido_url',
      data_nota_entrada = CASE WHEN _dados ? 'data_nota_entrada' THEN nullif(_dados->>'data_nota_entrada','')::date ELSE data_nota_entrada END,
      updated_at = now()
    WHERE id = v_oc_id;
  END IF;

  SELECT empresa_id, numero INTO v_empresa, v_e2_num FROM public.ocs_p_acabado WHERE id = v_oc_id;
  -- [e2 grade] ordem unica de travas (card, CAD, card, produto) ANTES de qualquer produto do pedido (o gatilho do item trava o produto a cada item e o espelho trava o card): os produtos dos itens gravados e do payload que sao DESTA loja
  -- (os de fora seguem como antes: a trava de loja do item recusa). Depois da trava le o vinculo de novo: se algum produto trocou de card no meio, outra pessoa mexeu.
  -- T4-m1 (dados forjados, falha FECHADA antes de gravar item ou grade): cor/apelido que nao e identificador (uuid) em texto canonico e quantidade pedida acima do inteiro; so olha lista/objeto bem formados (nada de 22023 aqui)
  IF jsonb_typeof(_itens) = 'array' AND EXISTS (
       SELECT 1 FROM jsonb_array_elements(_itens) x
        WHERE jsonb_typeof(x) = 'object'
          AND (EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(x -> 'variantes') = 'array' THEN x -> 'variantes' ELSE '[]'::jsonb END) e
                        WHERE jsonb_typeof(e) = 'object'
                          AND (nullif(e ->> 'cor_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                               OR nullif(e ->> 'cor_apelido_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
               OR (SELECT coalesce(sum(CASE WHEN jsonb_typeof(t.value) = 'object' AND (t.value ->> 'pedida') ~ '^[0-9]+([.][0-9]+)?$' THEN (t.value ->> 'pedida')::numeric ELSE 0 END), 0)
                     FROM jsonb_each(CASE WHEN jsonb_typeof(x -> 'grade_detalhe') = 'object' THEN x -> 'grade_detalhe' ELSE '{}'::jsonb END) o
                          CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(o.value) = 'object' THEN o.value ELSE '{}'::jsonb END) t) > 2147483647)) THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: cor do pedido invalida ou quantidade pedida acima do limite' USING ERRCODE = 'P0001';
  END IF;
  v_e2_prods := ARRAY(SELECT DISTINCT x.p FROM (SELECT i.produto_acabado_id AS p FROM public.ocs_p_acabado_itens i WHERE i.oc_id = v_oc_id
                                                   UNION
                                                   SELECT nullif(e ->> 'produto_acabado_id', '')::uuid FROM jsonb_array_elements(coalesce(_itens, '[]'::jsonb)) e) x
                        JOIN public.produtos_acabados pr ON pr.id = x.p AND pr.tenant_id = v_tenant WHERE x.p IS NOT NULL ORDER BY x.p);
  v_e2_cards := ARRAY(SELECT DISTINCT pr.modelo_id FROM public.produtos_acabados pr WHERE pr.id = ANY (v_e2_prods) AND pr.modelo_id IS NOT NULL ORDER BY 1);
  PERFORM public._grade_comprado_travar(v_e2_cards, 'pa', v_e2_prods);
  v_e2_cards2 := ARRAY(SELECT DISTINCT pr.modelo_id FROM public.produtos_acabados pr WHERE pr.id = ANY (v_e2_prods) AND pr.modelo_id IS NOT NULL ORDER BY 1);
  IF v_e2_cards2 IS DISTINCT FROM v_e2_cards THEN
    RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
  END IF;

  -- Evita colisao do UNIQUE(oc_id, ordem) ao renumerar na ordem do payload: desloca os itens existentes para uma faixa alta
  -- (os finais serao 1..N dentro do loop). Itens novos recebem v_ordem 1..N direto (fora da faixa alta).
  UPDATE public.ocs_p_acabado_itens SET ordem = ordem + 1000000 WHERE oc_id = v_oc_id;

  -- diff por id: percorre os itens enviados (estado completo)
  FOR it IN SELECT jsonb_array_elements(coalesce(_itens, '[]'::jsonb)) LOOP
    v_ordem := v_ordem + 1;
    v_item_id := nullif(it->>'id','')::uuid;
    -- [#16] responsavel do recebimento: mesma loja (a FK so garante que o colaborador existe). Chave ausente = nada a conferir.
    v_resp := CASE WHEN it ? 'responsavel_recebimento_id' THEN nullif(it->>'responsavel_recebimento_id','')::uuid END;
    IF v_resp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.colaboradores WHERE id = v_resp AND tenant_id = v_tenant) THEN
      RAISE EXCEPTION 'responsavel_loja_diferente: o responsavel pelo recebimento e de outra loja' USING ERRCODE = 'P0001';
    END IF;

    IF v_item_id IS NOT NULL THEN
      -- item EXISTENTE: atualiza. Recebido trava valor/qtd/grade pedida.
      SELECT status, valor_unitario, desconto_pct, qtd_total, grade_detalhe, produto_acabado_id, grade_proporcao, variantes
        INTO v_atual FROM public.ocs_p_acabado_itens WHERE id = v_item_id AND oc_id = v_oc_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: item' USING ERRCODE = 'P0002'; END IF;

      -- trocar o produto de um item avulso = "vincular" legado (sem exigir mesmo fornecedor)
      v_prod_id := coalesce(nullif(it->>'produto_acabado_id','')::uuid, v_atual.produto_acabado_id);
      v_qtd := coalesce(nullif(it->>'qtd_total','')::int, 0);
      v_vu := coalesce(nullif(it->>'valor_unitario','')::numeric, 0);
      v_dp := coalesce(nullif(it->>'desconto_pct','')::numeric, 0);

      IF v_atual.status = 'recebido' THEN
        IF v_vu IS DISTINCT FROM v_atual.valor_unitario OR v_dp IS DISTINCT FROM v_atual.desconto_pct
           OR v_qtd IS DISTINCT FROM v_atual.qtd_total
           OR public._pa_grade_pedida_only(coalesce(it->'grade_detalhe','{}'::jsonb)) IS DISTINCT FROM public._pa_grade_pedida_only(v_atual.grade_detalhe) THEN
          raise exception 'Item recebido - desfaca o recebimento para alterar valores.' using errcode = 'P0001';
        END IF;
      END IF;

      -- grade negativa / Σ pedida <> qtd
      SELECT coalesce(bool_or(coalesce(nullif(t.value->>'pedida','')::numeric,0) < 0
             or coalesce(nullif(t.value->>'recebida','')::numeric,0) < 0 or coalesce(nullif(t.value->>'defeito','')::numeric,0) < 0), false),
             coalesce(sum(coalesce(nullif(t.value->>'pedida','')::numeric,0)),0)
        INTO v_tem_neg, v_soma_pedida
        FROM jsonb_each(coalesce(it->'grade_detalhe','{}'::jsonb)) o CROSS JOIN LATERAL jsonb_each(o.value) t;
      IF v_tem_neg THEN raise exception 'As quantidades da grade nao podem ser negativas.' using errcode = 'P0001'; END IF;
      IF v_qtd > 0 AND v_soma_pedida <> v_qtd THEN
        raise exception 'A soma da grade pedida (%) difere da quantidade total (%)', v_soma_pedida, v_qtd using errcode = 'P0001';
      END IF;

      v_bruto := round(v_qtd * v_vu, 2);
      v_vtd := round(v_bruto * (1 - v_dp / 100.0), 2);
      v_vur := CASE WHEN v_qtd > 0 THEN round(v_vtd / v_qtd, 2) ELSE 0 END;

      UPDATE public.ocs_p_acabado_itens SET
        ordem = v_ordem,
        produto_acabado_id = v_prod_id,
        nome_produto = coalesce(nullif(it->>'nome_produto',''), nome_produto),
        grupo_id = nullif(it->>'grupo_id','')::uuid,
        categoria_id = nullif(it->>'categoria_id','')::uuid,
        subcategoria1_id = nullif(it->>'subcategoria1_id','')::uuid,
        subcategoria2_id = nullif(it->>'subcategoria2_id','')::uuid,
        ref_fornecedor = it->>'ref_fornecedor',
        composicao = it->>'composicao',
        grade_proporcao = coalesce(it->'grade_proporcao','{}'::jsonb),
        grade_detalhe = coalesce(it->'grade_detalhe','{}'::jsonb),
        variantes = coalesce(it->'variantes','[]'::jsonb),
        qtd_total = v_qtd, valor_unitario = v_vu, desconto_pct = v_dp,
        valor_bruto = v_bruto, valor_total_desconto = v_vtd, valor_unitario_real = v_vur,
        -- [#16] recebimento do produto grava no Salvar (chave AUSENTE = mantem; vazio/null = limpa). NAO muda status nem materializa CAD/CQ.
        data_entrega = CASE WHEN it ? 'data_entrega' THEN nullif(it->>'data_entrega','')::date ELSE data_entrega END,
        nota_fiscal = CASE WHEN it ? 'nota_fiscal' THEN nullif(it->>'nota_fiscal','') ELSE nota_fiscal END,
        anexo_nf_url = CASE WHEN it ? 'anexo_nf_url' THEN nullif(it->>'anexo_nf_url','') ELSE anexo_nf_url END,
        responsavel_recebimento_id = CASE WHEN it ? 'responsavel_recebimento_id' THEN v_resp ELSE responsavel_recebimento_id END,
        devolucao = CASE WHEN it ? 'devolucao' THEN nullif(it->>'devolucao','') ELSE devolucao END,
        revisao = CASE WHEN it ? 'revisao' THEN nullif(it->>'revisao','') ELSE revisao END,
        updated_at = now()
      WHERE id = v_item_id AND oc_id = v_oc_id;
      v_ids_mantidos := v_ids_mantidos || v_item_id;
      -- [e2 grade] item TOCADO (pedida, total, proporcao, cores ou produto diferentes do gravado; formato e celula zerada nao contam) com produto: a grade do pedido vai para o produto e para o card
      -- (recebido, custo fechado e item sem cores nao gravam; devolve o motivo). Item nao tocado nao e processado (divergencia antiga fica para o acerto da ida).
      IF v_prod_id IS NOT NULL AND (v_prod_id IS DISTINCT FROM v_atual.produto_acabado_id
           OR public._grade_comprado_item_foto(it->'grade_proporcao', it->'grade_detalhe', it->'variantes', v_qtd)
              IS DISTINCT FROM public._grade_comprado_item_foto(v_atual.grade_proporcao, v_atual.grade_detalhe, v_atual.variantes, v_atual.qtd_total)) THEN
        PERFORM public._grade_comprado_oc_para_produto('pa', v_item_id, 'Grade espelhada da OC ' || coalesce(v_e2_num, ''));
      END IF;

    ELSIF coalesce((it->>'do_produto')::boolean, false) AND nullif(it->>'produto_acabado_id','') IS NOT NULL THEN
      -- "Adicionar produto" (P-358): monta do produto no servidor. OC recebida recusa; fornecedor igual; motivos.
      v_prod_id := (it->>'produto_acabado_id')::uuid;
      SELECT status INTO v_oc_status FROM public.ocs_p_acabado WHERE id = v_oc_id;
      IF v_oc_status = 'recebido' THEN
        RAISE EXCEPTION 'oc_recebida_nao_adiciona: OC recebida nao aceita produtos novos' USING ERRCODE = 'P0001';
      END IF;
      PERFORM 1 FROM public.produtos_acabados WHERE id = v_prod_id AND tenant_id = v_tenant FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002'; END IF;
      IF v_empresa IS DISTINCT FROM (SELECT empresa_id FROM public.produtos_acabados WHERE id = v_prod_id) THEN
        RAISE EXCEPTION 'fornecedor_diferente: o produto e de outro fornecedor' USING ERRCODE = 'P0001';
      END IF;
      v_mot := public._oc_produto_motivos('pa', v_prod_id);
      IF array_length(v_mot, 1) IS NOT NULL THEN
        RAISE EXCEPTION 'pedido_recusado: %: %', (SELECT nome FROM public.produtos_acabados WHERE id = v_prod_id),
          array_to_string(v_mot, ', ') USING ERRCODE = 'P0001';
      END IF;
      v_montado := public._ocpa_item_de_produto(v_tenant, v_prod_id);
      INSERT INTO public.ocs_p_acabado_itens (
        tenant_id, oc_id, ordem, produto_acabado_id, nome_produto, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        ref_fornecedor, composicao, grade_proporcao, grade_detalhe, variantes, qtd_total, valor_unitario, desconto_pct,
        valor_bruto, valor_total_desconto, valor_unitario_real,
        data_entrega, nota_fiscal, anexo_nf_url, responsavel_recebimento_id, devolucao, revisao)
      VALUES (
        v_tenant, v_oc_id, v_ordem, v_prod_id, v_montado->>'nome_produto', nullif(v_montado->>'grupo_id','')::uuid, nullif(v_montado->>'categoria_id','')::uuid,
        nullif(v_montado->>'subcategoria1_id','')::uuid, nullif(v_montado->>'subcategoria2_id','')::uuid,
        v_montado->>'ref_fornecedor', v_montado->>'composicao', coalesce(v_montado->'grade_proporcao','{}'::jsonb),
        coalesce(v_montado->'grade_detalhe','{}'::jsonb), coalesce(v_montado->'variantes','[]'::jsonb),
        coalesce((v_montado->>'qtd_total')::int, 0), coalesce((v_montado->>'valor_unitario')::numeric, 0),
        coalesce((v_montado->>'desconto_pct')::numeric, 0), coalesce((v_montado->>'valor_bruto')::numeric, 0),
        coalesce((v_montado->>'valor_total_desconto')::numeric, 0), coalesce((v_montado->>'valor_unitario_real')::numeric, 0),
        nullif(it->>'data_entrega','')::date, nullif(it->>'nota_fiscal',''), nullif(it->>'anexo_nf_url',''), v_resp, nullif(it->>'devolucao',''), nullif(it->>'revisao',''))
      RETURNING id INTO v_item_id;
      v_ids_mantidos := v_ids_mantidos || v_item_id;

    ELSE
      -- item avulso digitado (sem id, sem do_produto)
      v_qtd := coalesce(nullif(it->>'qtd_total','')::int, 0);
      v_vu := coalesce(nullif(it->>'valor_unitario','')::numeric, 0);
      v_dp := coalesce(nullif(it->>'desconto_pct','')::numeric, 0);
      -- [P-382 #3] mesma validacao do item existente (grade negativa / soma pedida <> qtd) tambem no avulso novo
      SELECT coalesce(bool_or(coalesce(nullif(t.value->>'pedida','')::numeric,0) < 0
             or coalesce(nullif(t.value->>'recebida','')::numeric,0) < 0 or coalesce(nullif(t.value->>'defeito','')::numeric,0) < 0), false),
             coalesce(sum(coalesce(nullif(t.value->>'pedida','')::numeric,0)),0)
        INTO v_tem_neg, v_soma_pedida
        FROM jsonb_each(coalesce(it->'grade_detalhe','{}'::jsonb)) o CROSS JOIN LATERAL jsonb_each(o.value) t;
      IF v_tem_neg THEN raise exception 'As quantidades da grade nao podem ser negativas.' using errcode = 'P0001'; END IF;
      IF v_qtd > 0 AND v_soma_pedida <> v_qtd THEN
        raise exception 'A soma da grade pedida (%) difere da quantidade total (%)', v_soma_pedida, v_qtd using errcode = 'P0001';
      END IF;
      v_bruto := round(v_qtd * v_vu, 2); v_vtd := round(v_bruto * (1 - v_dp / 100.0), 2);
      v_vur := CASE WHEN v_qtd > 0 THEN round(v_vtd / v_qtd, 2) ELSE 0 END;
      INSERT INTO public.ocs_p_acabado_itens (
        tenant_id, oc_id, ordem, produto_acabado_id, nome_produto, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        ref_fornecedor, composicao, grade_proporcao, grade_detalhe, variantes, qtd_total, valor_unitario, desconto_pct,
        valor_bruto, valor_total_desconto, valor_unitario_real,
        data_entrega, nota_fiscal, anexo_nf_url, responsavel_recebimento_id, devolucao, revisao)
      VALUES (
        v_tenant, v_oc_id, v_ordem, nullif(it->>'produto_acabado_id','')::uuid, coalesce(nullif(it->>'nome_produto',''), ''),
        nullif(it->>'grupo_id','')::uuid, nullif(it->>'categoria_id','')::uuid, nullif(it->>'subcategoria1_id','')::uuid,
        nullif(it->>'subcategoria2_id','')::uuid, it->>'ref_fornecedor', it->>'composicao', coalesce(it->'grade_proporcao','{}'::jsonb),
        coalesce(it->'grade_detalhe','{}'::jsonb), coalesce(it->'variantes','[]'::jsonb), v_qtd, v_vu, v_dp, v_bruto, v_vtd, v_vur,
        nullif(it->>'data_entrega','')::date, nullif(it->>'nota_fiscal',''), nullif(it->>'anexo_nf_url',''), v_resp, nullif(it->>'devolucao',''), nullif(it->>'revisao',''))
      RETURNING id INTO v_item_id;
      v_ids_mantidos := v_ids_mantidos || v_item_id;
      -- [e2 grade] item novo digitado COM produto conta como tocado (o item nascido de "Adicionar produto" nasce igual ao produto: nao chama)
      IF nullif(it->>'produto_acabado_id', '') IS NOT NULL THEN
        PERFORM public._grade_comprado_oc_para_produto('pa', v_item_id, 'Grade espelhada da OC ' || coalesce(v_e2_num, ''));
      END IF;
    END IF;
  END LOOP;

  -- itens AUSENTES = tirar. Item recebido nao sai; lista final vazia com itens no servidor recusa.
  IF EXISTS (SELECT 1 FROM public.ocs_p_acabado_itens WHERE oc_id = v_oc_id AND status = 'recebido'
             AND NOT (id = ANY(v_ids_mantidos))) THEN
    RAISE EXCEPTION 'item_recebido_nao_sai: ha produto recebido que nao pode ser tirado' USING ERRCODE = 'P0001';
  END IF;
  IF array_length(v_ids_mantidos, 1) IS NULL AND EXISTS (SELECT 1 FROM public.ocs_p_acabado_itens WHERE oc_id = v_oc_id) THEN
    RAISE EXCEPTION 'oc_sem_produtos: exclua a OC' USING ERRCODE = 'P0001';
  END IF;
  DELETE FROM public.ocs_p_acabado_itens WHERE oc_id = v_oc_id AND NOT (id = ANY(v_ids_mantidos));

  -- UPDATE unico do cabecalho (derivados; refaz parcelas) + sincroniza preco do produto POR item
  PERFORM public._ocpa_aplicar_derivados(v_oc_id);
  FOR v_prod_id IN
    SELECT DISTINCT produto_acabado_id FROM public.ocs_p_acabado_itens WHERE oc_id = v_oc_id AND produto_acabado_id IS NOT NULL
  LOOP
    UPDATE public.produtos_acabados pa SET
      valor_unitario = it2.valor_unitario, desconto_pct = it2.desconto_pct, updated_at = now()
      FROM public.ocs_p_acabado_itens it2
      WHERE pa.id = v_prod_id AND pa.tenant_id = v_tenant AND it2.oc_id = v_oc_id AND it2.produto_acabado_id = v_prod_id;
    PERFORM public._pa_recomputar_precos_modelo(v_prod_id);
  END LOOP;

  RETURN v_oc_id;
END $function$;

CREATE OR REPLACE FUNCTION public._salvar_oc_importado_itens_core(_id uuid, _dados jsonb, _itens jsonb, _etapas jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_oc_id uuid;
  v_rev int;
  v_oc_status text;
  it jsonb;
  v_item_id uuid;
  v_ids_mantidos uuid[] := ARRAY[]::uuid[];
  v_ordem int := 0;
  v_prod_id uuid;
  v_montado jsonb;
  v_mot text[];
  v_empresa uuid;
  v_atual record;
  v_bruto numeric; v_vtd numeric; v_vur numeric;
  v_qtd int; v_vu numeric; v_dp numeric; v_peso numeric; v_tr numeric;
  v_soma_pedida numeric; v_tem_neg boolean;
  v_sig text;
  v_etapas jsonb; rec jsonb; v_soma_merc numeric; v_soma_frete numeric;
  v_resp uuid;
  v_e2_prods uuid[];    -- [e2 grade] produtos do pedido (itens gravados + payload) desta loja
  v_e2_cards uuid[];    -- [e2 grade] cards desses produtos
  v_e2_cards2 uuid[];   -- [e2 grade] os mesmos, lidos de novo depois da trava
  v_e2_num text;        -- [e2 grade] numero da OC (motivo da Auditoria)
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant' USING ERRCODE = '42501';
  END IF;

  IF _id IS NULL THEN
    -- OC avulsa nova: numero pelo helper; cabecalho em branco (produtos vem nos itens; moeda/cotacoes vem em _dados).
    v_empresa := nullif(_dados->>'empresa_id','')::uuid;
    v_sig := public._oc_lote_sigla(v_empresa, '[]'::jsonb);
    INSERT INTO public.ocs_importado (
      tenant_id, numero, nome_produto, empresa_id, representante_id, data_pedido, data_prevista, data_nota_entrada,
      anexo_pedido_url, moeda_compra, moeda_intermediaria, cotacao_ref, cotacao_final,
      qtd_total, valor_bruto, valor_total_desconto, valor_unitario_real, custo_unitario_landed_real
    ) VALUES (
      v_tenant, coalesce(nullif(btrim(_dados->>'numero'),''), public._oc_numero_proximo('ocs_importado', v_tenant, v_sig)), NULL, v_empresa, nullif(_dados->>'representante_id','')::uuid,
      coalesce(nullif(_dados->>'data_pedido','')::date, current_date), nullif(_dados->>'data_prevista','')::date,
      nullif(_dados->>'data_nota_entrada','')::date, _dados->>'anexo_pedido_url',
      coalesce(nullif(_dados->>'moeda_compra',''), 'RMB'), nullif(_dados->>'moeda_intermediaria',''),
      coalesce(nullif(_dados->>'cotacao_ref','')::numeric, 0), coalesce(nullif(_dados->>'cotacao_final','')::numeric, 0),
      0, 0, 0, 0, 0
    ) RETURNING id INTO v_oc_id;
  ELSE
    SELECT rev, status INTO v_rev, v_oc_status FROM public.ocs_importado WHERE id = _id AND tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: oc' USING ERRCODE = 'P0002'; END IF;
    IF _rev_base IS NOT NULL AND v_rev IS DISTINCT FROM _rev_base THEN
      RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
    END IF;
    v_oc_id := _id;
    UPDATE public.ocs_importado SET
      numero = coalesce(nullif(btrim(_dados->>'numero'),''), numero),
      empresa_id = nullif(_dados->>'empresa_id','')::uuid,
      representante_id = nullif(_dados->>'representante_id','')::uuid,
      data_pedido = coalesce(nullif(_dados->>'data_pedido','')::date, data_pedido),
      data_prevista = nullif(_dados->>'data_prevista','')::date,
      anexo_pedido_url = _dados->>'anexo_pedido_url',
      -- moeda/cotacoes sao do cabecalho (OC inteira): so sobrescreve quando a chave vem em _dados (chave ausente = mantem).
      moeda_compra = CASE WHEN _dados ? 'moeda_compra' THEN coalesce(nullif(_dados->>'moeda_compra',''), moeda_compra) ELSE moeda_compra END,
      moeda_intermediaria = CASE WHEN _dados ? 'moeda_intermediaria' THEN nullif(_dados->>'moeda_intermediaria','') ELSE moeda_intermediaria END,
      cotacao_ref = CASE WHEN _dados ? 'cotacao_ref' THEN coalesce(nullif(_dados->>'cotacao_ref','')::numeric, 0) ELSE cotacao_ref END,
      cotacao_final = CASE WHEN _dados ? 'cotacao_final' THEN coalesce(nullif(_dados->>'cotacao_final','')::numeric, 0) ELSE cotacao_final END,
      data_nota_entrada = CASE WHEN _dados ? 'data_nota_entrada' THEN nullif(_dados->>'data_nota_entrada','')::date ELSE data_nota_entrada END,
      updated_at = now()
    WHERE id = v_oc_id;
  END IF;

  SELECT empresa_id, numero INTO v_empresa, v_e2_num FROM public.ocs_importado WHERE id = v_oc_id;
  -- [e2 grade] ordem unica de travas (card, CAD, card, produto) ANTES de qualquer produto do pedido (o gatilho do item trava o produto a cada item e o espelho trava o card): os produtos dos itens gravados e do payload que sao DESTA loja
  -- (os de fora seguem como antes: a trava de loja do item recusa). Depois da trava le o vinculo de novo: se algum produto trocou de card no meio, outra pessoa mexeu.
  -- T4-m1 (dados forjados, falha FECHADA antes de gravar item ou grade): cor/apelido que nao e identificador (uuid) em texto canonico e quantidade pedida acima do inteiro; so olha lista/objeto bem formados (nada de 22023 aqui)
  IF jsonb_typeof(_itens) = 'array' AND EXISTS (
       SELECT 1 FROM jsonb_array_elements(_itens) x
        WHERE jsonb_typeof(x) = 'object'
          AND (EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(x -> 'variantes') = 'array' THEN x -> 'variantes' ELSE '[]'::jsonb END) e
                        WHERE jsonb_typeof(e) = 'object'
                          AND (nullif(e ->> 'cor_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                               OR nullif(e ->> 'cor_apelido_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
               OR (SELECT coalesce(sum(CASE WHEN jsonb_typeof(t.value) = 'object' AND (t.value ->> 'pedida') ~ '^[0-9]+([.][0-9]+)?$' THEN (t.value ->> 'pedida')::numeric ELSE 0 END), 0)
                     FROM jsonb_each(CASE WHEN jsonb_typeof(x -> 'grade_detalhe') = 'object' THEN x -> 'grade_detalhe' ELSE '{}'::jsonb END) o
                          CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(o.value) = 'object' THEN o.value ELSE '{}'::jsonb END) t) > 2147483647)) THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: cor do pedido invalida ou quantidade pedida acima do limite' USING ERRCODE = 'P0001';
  END IF;
  v_e2_prods := ARRAY(SELECT DISTINCT x.p FROM (SELECT i.produto_importado_id AS p FROM public.ocs_importado_itens i WHERE i.oc_id = v_oc_id
                                                   UNION
                                                   SELECT nullif(e ->> 'produto_importado_id', '')::uuid FROM jsonb_array_elements(coalesce(_itens, '[]'::jsonb)) e) x
                        JOIN public.produtos_importados pr ON pr.id = x.p AND pr.tenant_id = v_tenant WHERE x.p IS NOT NULL ORDER BY x.p);
  v_e2_cards := ARRAY(SELECT DISTINCT pr.modelo_id FROM public.produtos_importados pr WHERE pr.id = ANY (v_e2_prods) AND pr.modelo_id IS NOT NULL ORDER BY 1);
  PERFORM public._grade_comprado_travar(v_e2_cards, 'pi', v_e2_prods);
  v_e2_cards2 := ARRAY(SELECT DISTINCT pr.modelo_id FROM public.produtos_importados pr WHERE pr.id = ANY (v_e2_prods) AND pr.modelo_id IS NOT NULL ORDER BY 1);
  IF v_e2_cards2 IS DISTINCT FROM v_e2_cards THEN
    RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
  END IF;

  -- Evita colisao do UNIQUE(oc_id, ordem) ao renumerar na ordem do payload (faixa alta antes do loop; igual PA).
  UPDATE public.ocs_importado_itens SET ordem = ordem + 1000000 WHERE oc_id = v_oc_id;

  -- diff por id: percorre os itens enviados (estado completo)
  FOR it IN SELECT jsonb_array_elements(coalesce(_itens, '[]'::jsonb)) LOOP
    v_ordem := v_ordem + 1;
    v_item_id := nullif(it->>'id','')::uuid;
    -- [#16] responsavel do recebimento: mesma loja (a FK so garante que o colaborador existe). Chave ausente = nada a conferir.
    v_resp := CASE WHEN it ? 'responsavel_recebimento_id' THEN nullif(it->>'responsavel_recebimento_id','')::uuid END;
    IF v_resp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.colaboradores WHERE id = v_resp AND tenant_id = v_tenant) THEN
      RAISE EXCEPTION 'responsavel_loja_diferente: o responsavel pelo recebimento e de outra loja' USING ERRCODE = 'P0001';
    END IF;

    IF v_item_id IS NOT NULL THEN
      SELECT status, valor_unitario_m1, desconto_pct, qtd_total, grade_detalhe, produto_importado_id, grade_proporcao, variantes
        INTO v_atual FROM public.ocs_importado_itens WHERE id = v_item_id AND oc_id = v_oc_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: item' USING ERRCODE = 'P0002'; END IF;

      v_prod_id := coalesce(nullif(it->>'produto_importado_id','')::uuid, v_atual.produto_importado_id);
      v_qtd := coalesce(nullif(it->>'qtd_total','')::int, 0);
      v_vu := coalesce(nullif(it->>'valor_unitario_m1','')::numeric, 0);
      v_dp := coalesce(nullif(it->>'desconto_pct','')::numeric, 0);
      v_peso := coalesce(nullif(it->>'peso_kg','')::numeric, 0);
      v_tr := coalesce(nullif(it->>'transporte_m2','')::numeric, 0);

      IF v_atual.status = 'recebido' THEN
        IF v_vu IS DISTINCT FROM v_atual.valor_unitario_m1 OR v_dp IS DISTINCT FROM v_atual.desconto_pct
           OR v_qtd IS DISTINCT FROM v_atual.qtd_total
           OR public._pa_grade_pedida_only(coalesce(it->'grade_detalhe','{}'::jsonb)) IS DISTINCT FROM public._pa_grade_pedida_only(v_atual.grade_detalhe) THEN
          raise exception 'Item recebido - desfaca o recebimento para alterar valores.' using errcode = 'P0001';
        END IF;
      END IF;

      SELECT coalesce(bool_or(coalesce(nullif(t.value->>'pedida','')::numeric,0) < 0
             or coalesce(nullif(t.value->>'recebida','')::numeric,0) < 0 or coalesce(nullif(t.value->>'defeito','')::numeric,0) < 0), false),
             coalesce(sum(coalesce(nullif(t.value->>'pedida','')::numeric,0)),0)
        INTO v_tem_neg, v_soma_pedida
        FROM jsonb_each(coalesce(it->'grade_detalhe','{}'::jsonb)) o CROSS JOIN LATERAL jsonb_each(o.value) t;
      IF v_tem_neg THEN raise exception 'As quantidades da grade nao podem ser negativas.' using errcode = 'P0001'; END IF;
      IF v_qtd > 0 AND v_soma_pedida <> v_qtd THEN
        raise exception 'A soma da grade pedida (%) difere da quantidade total (%)', v_soma_pedida, v_qtd using errcode = 'P0001';
      END IF;

      v_bruto := round(v_qtd * v_vu, 2);
      v_vtd := round(v_bruto * (1 - v_dp / 100.0), 2);
      v_vur := CASE WHEN v_qtd > 0 THEN round(v_vtd / v_qtd, 2) ELSE 0 END;

      UPDATE public.ocs_importado_itens SET
        ordem = v_ordem,
        produto_importado_id = v_prod_id,
        nome_produto = coalesce(nullif(it->>'nome_produto',''), nome_produto),
        grupo_id = nullif(it->>'grupo_id','')::uuid,
        categoria_id = nullif(it->>'categoria_id','')::uuid,
        subcategoria1_id = nullif(it->>'subcategoria1_id','')::uuid,
        subcategoria2_id = nullif(it->>'subcategoria2_id','')::uuid,
        ref_fornecedor = it->>'ref_fornecedor',
        composicao = it->>'composicao',
        grade_proporcao = coalesce(it->'grade_proporcao','{}'::jsonb),
        grade_detalhe = coalesce(it->'grade_detalhe','{}'::jsonb),
        variantes = coalesce(it->'variantes','[]'::jsonb),
        qtd_total = v_qtd, valor_unitario_m1 = v_vu, desconto_pct = v_dp, peso_kg = v_peso, transporte_m2 = v_tr,
        valor_bruto = v_bruto, valor_total_desconto = v_vtd, valor_unitario_real = v_vur,
        -- [#16] recebimento do produto grava no Salvar (chave AUSENTE = mantem; vazio/null = limpa). NAO muda status nem materializa CAD/CQ.
        data_entrega = CASE WHEN it ? 'data_entrega' THEN nullif(it->>'data_entrega','')::date ELSE data_entrega END,
        nota_fiscal = CASE WHEN it ? 'nota_fiscal' THEN nullif(it->>'nota_fiscal','') ELSE nota_fiscal END,
        anexo_nf_url = CASE WHEN it ? 'anexo_nf_url' THEN nullif(it->>'anexo_nf_url','') ELSE anexo_nf_url END,
        responsavel_recebimento_id = CASE WHEN it ? 'responsavel_recebimento_id' THEN v_resp ELSE responsavel_recebimento_id END,
        devolucao = CASE WHEN it ? 'devolucao' THEN nullif(it->>'devolucao','') ELSE devolucao END,
        revisao = CASE WHEN it ? 'revisao' THEN nullif(it->>'revisao','') ELSE revisao END,
        updated_at = now()
      WHERE id = v_item_id AND oc_id = v_oc_id;
      v_ids_mantidos := v_ids_mantidos || v_item_id;
      -- [e2 grade] item TOCADO (pedida, total, proporcao, cores ou produto diferentes do gravado; formato e celula zerada nao contam) com produto: a grade do pedido vai para o produto e para o card
      -- (recebido, custo fechado e item sem cores nao gravam; devolve o motivo). Item nao tocado nao e processado (divergencia antiga fica para o acerto da ida).
      IF v_prod_id IS NOT NULL AND (v_prod_id IS DISTINCT FROM v_atual.produto_importado_id
           OR public._grade_comprado_item_foto(it->'grade_proporcao', it->'grade_detalhe', it->'variantes', v_qtd)
              IS DISTINCT FROM public._grade_comprado_item_foto(v_atual.grade_proporcao, v_atual.grade_detalhe, v_atual.variantes, v_atual.qtd_total)) THEN
        PERFORM public._grade_comprado_oc_para_produto('pi', v_item_id, 'Grade espelhada da OC ' || coalesce(v_e2_num, ''));
      END IF;

    ELSIF coalesce((it->>'do_produto')::boolean, false) AND nullif(it->>'produto_importado_id','') IS NOT NULL THEN
      v_prod_id := (it->>'produto_importado_id')::uuid;
      SELECT status INTO v_oc_status FROM public.ocs_importado WHERE id = v_oc_id;
      IF v_oc_status = 'recebido' THEN
        RAISE EXCEPTION 'oc_recebida_nao_adiciona: OC recebida nao aceita produtos novos' USING ERRCODE = 'P0001';
      END IF;
      PERFORM 1 FROM public.produtos_importados WHERE id = v_prod_id AND tenant_id = v_tenant FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002'; END IF;
      IF v_empresa IS DISTINCT FROM (SELECT empresa_id FROM public.produtos_importados WHERE id = v_prod_id) THEN
        RAISE EXCEPTION 'fornecedor_diferente: o produto e de outro fornecedor' USING ERRCODE = 'P0001';
      END IF;
      IF coalesce((SELECT moeda_compra FROM public.produtos_importados WHERE id = v_prod_id),'RMB')
           IS DISTINCT FROM (SELECT coalesce(moeda_compra,'RMB') FROM public.ocs_importado WHERE id = v_oc_id)
         OR nullif((SELECT moeda_intermediaria FROM public.produtos_importados WHERE id = v_prod_id),'')
           IS DISTINCT FROM (SELECT nullif(moeda_intermediaria,'') FROM public.ocs_importado WHERE id = v_oc_id) THEN
        RAISE EXCEPTION 'moeda_diferente: o produto tem moeda diferente da OC' USING ERRCODE = 'P0001';
      END IF;
      v_mot := public._oc_produto_motivos('pi', v_prod_id);
      IF array_length(v_mot, 1) IS NOT NULL THEN
        RAISE EXCEPTION 'pedido_recusado: %: %', (SELECT nome FROM public.produtos_importados WHERE id = v_prod_id),
          array_to_string(v_mot, ', ') USING ERRCODE = 'P0001';
      END IF;
      v_montado := public._oci_item_de_produto(v_tenant, v_prod_id);
      INSERT INTO public.ocs_importado_itens (
        tenant_id, oc_id, ordem, produto_importado_id, nome_produto, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        ref_fornecedor, composicao, grade_proporcao, grade_detalhe, variantes, qtd_total, valor_unitario_m1, peso_kg, transporte_m2,
        desconto_pct, valor_bruto, valor_total_desconto, valor_unitario_real, custo_unitario_landed_real,
        data_entrega, nota_fiscal, anexo_nf_url, responsavel_recebimento_id, devolucao, revisao)
      VALUES (
        v_tenant, v_oc_id, v_ordem, v_prod_id, v_montado->>'nome_produto', nullif(v_montado->>'grupo_id','')::uuid, nullif(v_montado->>'categoria_id','')::uuid,
        nullif(v_montado->>'subcategoria1_id','')::uuid, nullif(v_montado->>'subcategoria2_id','')::uuid,
        v_montado->>'ref_fornecedor', v_montado->>'composicao', coalesce(v_montado->'grade_proporcao','{}'::jsonb),
        coalesce(v_montado->'grade_detalhe','{}'::jsonb), coalesce(v_montado->'variantes','[]'::jsonb),
        coalesce((v_montado->>'qtd_total')::int, 0), coalesce((v_montado->>'valor_unitario_m1')::numeric, 0),
        coalesce((v_montado->>'peso_kg')::numeric, 0), coalesce((v_montado->>'transporte_m2')::numeric, 0),
        coalesce((v_montado->>'desconto_pct')::numeric, 0), coalesce((v_montado->>'valor_bruto')::numeric, 0),
        coalesce((v_montado->>'valor_total_desconto')::numeric, 0), coalesce((v_montado->>'valor_unitario_real')::numeric, 0), 0,
        nullif(it->>'data_entrega','')::date, nullif(it->>'nota_fiscal',''), nullif(it->>'anexo_nf_url',''), v_resp, nullif(it->>'devolucao',''), nullif(it->>'revisao',''))
      RETURNING id INTO v_item_id;
      v_ids_mantidos := v_ids_mantidos || v_item_id;

    ELSE
      -- item avulso digitado (sem id, sem do_produto)
      v_qtd := coalesce(nullif(it->>'qtd_total','')::int, 0);
      v_vu := coalesce(nullif(it->>'valor_unitario_m1','')::numeric, 0);
      v_dp := coalesce(nullif(it->>'desconto_pct','')::numeric, 0);
      v_peso := coalesce(nullif(it->>'peso_kg','')::numeric, 0);
      v_tr := coalesce(nullif(it->>'transporte_m2','')::numeric, 0);
      -- [P-382 #3] mesma validacao do item existente (grade negativa / soma pedida <> qtd) tambem no avulso novo
      SELECT coalesce(bool_or(coalesce(nullif(t.value->>'pedida','')::numeric,0) < 0
             or coalesce(nullif(t.value->>'recebida','')::numeric,0) < 0 or coalesce(nullif(t.value->>'defeito','')::numeric,0) < 0), false),
             coalesce(sum(coalesce(nullif(t.value->>'pedida','')::numeric,0)),0)
        INTO v_tem_neg, v_soma_pedida
        FROM jsonb_each(coalesce(it->'grade_detalhe','{}'::jsonb)) o CROSS JOIN LATERAL jsonb_each(o.value) t;
      IF v_tem_neg THEN raise exception 'As quantidades da grade nao podem ser negativas.' using errcode = 'P0001'; END IF;
      IF v_qtd > 0 AND v_soma_pedida <> v_qtd THEN
        raise exception 'A soma da grade pedida (%) difere da quantidade total (%)', v_soma_pedida, v_qtd using errcode = 'P0001';
      END IF;
      v_bruto := round(v_qtd * v_vu, 2); v_vtd := round(v_bruto * (1 - v_dp / 100.0), 2);
      v_vur := CASE WHEN v_qtd > 0 THEN round(v_vtd / v_qtd, 2) ELSE 0 END;
      INSERT INTO public.ocs_importado_itens (
        tenant_id, oc_id, ordem, produto_importado_id, nome_produto, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        ref_fornecedor, composicao, grade_proporcao, grade_detalhe, variantes, qtd_total, valor_unitario_m1, peso_kg, transporte_m2,
        desconto_pct, valor_bruto, valor_total_desconto, valor_unitario_real, custo_unitario_landed_real,
        data_entrega, nota_fiscal, anexo_nf_url, responsavel_recebimento_id, devolucao, revisao)
      VALUES (
        v_tenant, v_oc_id, v_ordem, nullif(it->>'produto_importado_id','')::uuid, coalesce(nullif(it->>'nome_produto',''), ''),
        nullif(it->>'grupo_id','')::uuid, nullif(it->>'categoria_id','')::uuid, nullif(it->>'subcategoria1_id','')::uuid,
        nullif(it->>'subcategoria2_id','')::uuid, it->>'ref_fornecedor', it->>'composicao', coalesce(it->'grade_proporcao','{}'::jsonb),
        coalesce(it->'grade_detalhe','{}'::jsonb), coalesce(it->'variantes','[]'::jsonb), v_qtd, v_vu, v_peso, v_tr, v_dp, v_bruto, v_vtd, v_vur, 0,
        nullif(it->>'data_entrega','')::date, nullif(it->>'nota_fiscal',''), nullif(it->>'anexo_nf_url',''), v_resp, nullif(it->>'devolucao',''), nullif(it->>'revisao',''))
      RETURNING id INTO v_item_id;
      v_ids_mantidos := v_ids_mantidos || v_item_id;
      -- [e2 grade] item novo digitado COM produto conta como tocado (o item nascido de "Adicionar produto" nasce igual ao produto: nao chama)
      IF nullif(it->>'produto_importado_id', '') IS NOT NULL THEN
        PERFORM public._grade_comprado_oc_para_produto('pi', v_item_id, 'Grade espelhada da OC ' || coalesce(v_e2_num, ''));
      END IF;
    END IF;
  END LOOP;

  -- itens AUSENTES = tirar. Item recebido nao sai; lista final vazia com itens no servidor recusa.
  IF EXISTS (SELECT 1 FROM public.ocs_importado_itens WHERE oc_id = v_oc_id AND status = 'recebido'
             AND NOT (id = ANY(v_ids_mantidos))) THEN
    RAISE EXCEPTION 'item_recebido_nao_sai: ha produto recebido que nao pode ser tirado' USING ERRCODE = 'P0001';
  END IF;
  IF array_length(v_ids_mantidos, 1) IS NULL AND EXISTS (SELECT 1 FROM public.ocs_importado_itens WHERE oc_id = v_oc_id) THEN
    RAISE EXCEPTION 'oc_sem_produtos: exclua a OC' USING ERRCODE = 'P0001';
  END IF;
  DELETE FROM public.ocs_importado_itens WHERE oc_id = v_oc_id AND NOT (id = ANY(v_ids_mantidos));

  -- Etapas: estado completo (delete+reinsere), como _salvar_oc_importado_core. Σ%=100 por base (quando ha etapa daquela base);
  -- etapa de mercadoria com % > 0 e cotacao <= 0 recusa (so quando ha valor de compra = ha item com valor_unitario_m1 > 0).
  IF _etapas IS NOT NULL THEN
    v_etapas := coalesce(_etapas, '[]'::jsonb);
    SELECT coalesce(sum((e->>'percentual')::numeric),0) INTO v_soma_merc
      FROM jsonb_array_elements(v_etapas) e WHERE e->>'base' = 'mercadoria';
    SELECT coalesce(sum((e->>'percentual')::numeric),0) INTO v_soma_frete
      FROM jsonb_array_elements(v_etapas) e WHERE e->>'base' = 'frete';
    IF exists(select 1 from jsonb_array_elements(v_etapas) e where e->>'base'='mercadoria') AND round(v_soma_merc,2) <> 100 THEN
      RAISE EXCEPTION 'A soma das etapas de mercadoria (%) precisa fechar 100%%.', round(v_soma_merc,2) USING ERRCODE = 'P0001';
    END IF;
    IF exists(select 1 from jsonb_array_elements(v_etapas) e where e->>'base'='frete') AND round(v_soma_frete,2) <> 100 THEN
      RAISE EXCEPTION 'A soma das etapas de frete (%) precisa fechar 100%%.', round(v_soma_frete,2) USING ERRCODE = 'P0001';
    END IF;
    IF exists(select 1 from public.ocs_importado_itens where oc_id = v_oc_id and coalesce(valor_unitario_m1,0) > 0)
       AND exists(select 1 from jsonb_array_elements(v_etapas) e
                  where coalesce(nullif(e->>'base',''),'mercadoria') = 'mercadoria'
                    and coalesce(nullif(e->>'percentual','')::numeric, 0) > 0
                    and coalesce(nullif(e->>'cotacao','')::numeric, 0) <= 0) THEN
      RAISE EXCEPTION 'Informe a cotacao da etapa de mercadoria (percentual maior que zero e cotacao zerada).' USING ERRCODE = 'P0001';
    END IF;
    DELETE FROM public.ocs_importado_etapas WHERE oc_importado_id = v_oc_id;
    FOR rec IN SELECT * FROM jsonb_array_elements(v_etapas) LOOP
      INSERT INTO public.ocs_importado_etapas (tenant_id, oc_importado_id, ordem, rotulo, base, percentual, data_vencimento, cotacao)
      VALUES (v_tenant, v_oc_id, coalesce((rec->>'ordem')::int,0), nullif(rec->>'rotulo',''),
        coalesce(nullif(rec->>'base',''),'mercadoria'), coalesce((rec->>'percentual')::numeric,0),
        nullif(rec->>'data_vencimento','')::date, coalesce((rec->>'cotacao')::numeric,0));
    END LOOP;
  END IF;

  -- cambio/landed por item + UPDATE unico do cabecalho + parcelas EXPLICITAS (idempotente; o gatilho nao escuta estas colunas).
  PERFORM public._imp_recalcular_landed_real_oc(v_oc_id);
  PERFORM public._oci_aplicar_derivados(v_oc_id);
  PERFORM public._gerar_parcelas_importado(v_oc_id);

  RETURN v_oc_id;
END $function$;

CREATE OR REPLACE FUNCTION public._vincular_oc_p_acabado_core(_oc_id uuid, _produto_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid;
  v_ok boolean;
  v_e2_modelo uuid;     -- [e2 grade] card do produto, lido antes da trava
  v_e2_modelo2 uuid;    -- [e2 grade] o mesmo, lido de novo depois da trava
  v_e2_achou boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;
  v_tenant := public.get_user_tenant_id();
  if v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inativa ou sem tenant — operação não permitida' using errcode = '42501';
  end if;

  -- [r13] trava: cabecalho -> produto (ordem unica). O produto agora e um ITEM (ocs_p_acabado_itens).
  -- [e2 grade] ordem unica de travas (OC, card, CAD, card, produto): o card do produto e lido SEM trava, o cabecalho da OC e travado, card e produto pela ordem unica e o vinculo e lido de novo (mudou = outra pessoa mexeu).
  -- Produto de outra loja ou inexistente segue pela recusa de hoje (nao_encontrado: produto). Desvincular (produto nulo) nao trava nada a mais.
  IF _produto_id IS NOT NULL THEN
    SELECT p.modelo_id INTO v_e2_modelo FROM public.produtos_acabados p WHERE p.id = _produto_id AND p.tenant_id = v_tenant;
    v_e2_achou := FOUND;
  END IF;
  perform 1 from public.ocs_p_acabado where id = _oc_id and tenant_id = v_tenant for update;
  if not found then
    raise exception 'nao_encontrado: oc' using errcode = 'P0002';
  end if;
  IF v_e2_achou THEN
    PERFORM public._grade_comprado_travar(ARRAY[v_e2_modelo], 'pa', ARRAY[_produto_id]);
    SELECT p.modelo_id INTO v_e2_modelo2 FROM public.produtos_acabados p WHERE p.id = _produto_id AND p.tenant_id = v_tenant;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
    END IF;
    IF v_e2_modelo2 IS DISTINCT FROM v_e2_modelo THEN
      RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
    END IF;
  END IF;

  if _produto_id is null then
    -- (c) DESVINCULAR: OC de 1 item -> item.produto = NULL (legado). 2+ itens -> recusa (abra a OC para tirar o produto).
    declare v_n int; v_item uuid;
    begin
      select count(*) into v_n from public.ocs_p_acabado_itens where oc_id = _oc_id;
      if v_n >= 2 then
        raise exception 'oc_varios_produtos: abra a OC para tirar o produto' using errcode = 'P0001';
      end if;
      select id into v_item from public.ocs_p_acabado_itens where oc_id = _oc_id limit 1;
      if v_item is not null then
        update public.ocs_p_acabado_itens set produto_acabado_id = null, updated_at = now() where id = v_item;
      end if;
    end;
    return;
  end if;

  -- produto da loja
  select exists(select 1 from public.produtos_acabados where id = _produto_id and tenant_id = v_tenant for update) into v_ok;
  if not v_ok then
    raise exception 'nao_encontrado: produto' using errcode = 'P0002';
  end if;

  declare
    v_oc record; v_n int; v_item uuid; v_vu numeric; v_dp numeric; v_item_jsonb jsonb;
  begin
    select empresa_id, status, numero into v_oc from public.ocs_p_acabado where id = _oc_id;
    select count(*) into v_n from public.ocs_p_acabado_itens where oc_id = _oc_id;

    if v_n = 1 then
      select id into v_item from public.ocs_p_acabado_itens where oc_id = _oc_id and produto_acabado_id is null limit 1;
    end if;

    if v_item is not null then
      -- (a) VINCULAR item avulso legado: o unico item (sem produto) recebe o produto; o produto herda valor/desconto do item.
      select valor_unitario, desconto_pct into v_vu, v_dp from public.ocs_p_acabado_itens where id = v_item;
      update public.ocs_p_acabado_itens set produto_acabado_id = _produto_id, updated_at = now() where id = v_item;
      update public.produtos_acabados set valor_unitario = coalesce(v_vu,0), desconto_pct = coalesce(v_dp,0), updated_at = now()
        where id = _produto_id and tenant_id = v_tenant;
      -- [e2 grade] vincular avulso: a grade do pedido (item) vai para o produto e para o card; fora da proporcao recusa o vinculo; custo fechado, recebido ou item sem cores vinculam sem aplicar
      PERFORM public._grade_comprado_oc_para_produto('pa', v_item, 'Grade espelhada da OC ' || coalesce(v_oc.numero, ''));
    else
      -- (b) ADICIONAR o produto como item NOVO. OC encomendada + mesmo fornecedor + passa pelos motivos.
      if v_oc.status = 'recebido' then
        raise exception 'oc_recebida_nao_adiciona: OC recebida nao aceita produtos novos' using errcode = 'P0001';
      end if;
      if v_oc.empresa_id is distinct from (select empresa_id from public.produtos_acabados where id = _produto_id) then
        raise exception 'fornecedor_diferente: o produto e de outro fornecedor' using errcode = 'P0001';
      end if;
      declare v_mot text[]; begin
        v_mot := public._oc_produto_motivos('pa', _produto_id);
        if array_length(v_mot, 1) is not null then
          raise exception 'pedido_recusado: %: %', (select nome from public.produtos_acabados where id = _produto_id),
            array_to_string(v_mot, ', ') using errcode = 'P0001';
        end if;
      end;
      v_item_jsonb := public._ocpa_item_de_produto(v_tenant, _produto_id);
      insert into public.ocs_p_acabado_itens (
        tenant_id, oc_id, ordem, produto_acabado_id, nome_produto, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        ref_fornecedor, composicao, grade_proporcao, grade_detalhe, variantes, qtd_total, valor_unitario, desconto_pct,
        valor_bruto, valor_total_desconto, valor_unitario_real)
      values (
        v_tenant, _oc_id, coalesce((select max(ordem) from public.ocs_p_acabado_itens where oc_id = _oc_id), 0) + 1,
        _produto_id, v_item_jsonb->>'nome_produto', nullif(v_item_jsonb->>'grupo_id','')::uuid, nullif(v_item_jsonb->>'categoria_id','')::uuid,
        nullif(v_item_jsonb->>'subcategoria1_id','')::uuid, nullif(v_item_jsonb->>'subcategoria2_id','')::uuid,
        v_item_jsonb->>'ref_fornecedor', v_item_jsonb->>'composicao', coalesce(v_item_jsonb->'grade_proporcao','{}'::jsonb),
        coalesce(v_item_jsonb->'grade_detalhe','{}'::jsonb), coalesce(v_item_jsonb->'variantes','[]'::jsonb),
        coalesce((v_item_jsonb->>'qtd_total')::int, 0), coalesce((v_item_jsonb->>'valor_unitario')::numeric, 0),
        coalesce((v_item_jsonb->>'desconto_pct')::numeric, 0), coalesce((v_item_jsonb->>'valor_bruto')::numeric, 0),
        coalesce((v_item_jsonb->>'valor_total_desconto')::numeric, 0), coalesce((v_item_jsonb->>'valor_unitario_real')::numeric, 0));
    end if;

    -- UPDATE unico do cabecalho (totais derivados; o valor_total_desconto refaz as parcelas via trg_gerar_parcelas_ocpa).
    perform public._ocpa_aplicar_derivados(_oc_id);
    perform public._pa_recomputar_precos_modelo(_produto_id);
  end;
end;
$function$;

CREATE OR REPLACE FUNCTION public._vincular_oc_importado_core(_oc_id uuid, _produto_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid; v_ok boolean;
  v_e2_modelo uuid;     -- [e2 grade] card do produto, lido antes da trava
  v_e2_modelo2 uuid;    -- [e2 grade] o mesmo, lido de novo depois da trava
  v_e2_achou boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant' USING ERRCODE = '42501';
  END IF;

  -- trava: cabecalho -> produto (ordem unica). O produto agora e um ITEM (ocs_importado_itens).
  -- [e2 grade] ordem unica de travas (OC, card, CAD, card, produto): o card do produto e lido SEM trava, o cabecalho da OC e travado, card e produto pela ordem unica e o vinculo e lido de novo (mudou = outra pessoa mexeu).
  -- Produto de outra loja ou inexistente segue pela recusa de hoje (nao_encontrado: produto). Desvincular (produto nulo) nao trava nada a mais.
  IF _produto_id IS NOT NULL THEN
    SELECT p.modelo_id INTO v_e2_modelo FROM public.produtos_importados p WHERE p.id = _produto_id AND p.tenant_id = v_tenant;
    v_e2_achou := FOUND;
  END IF;
  PERFORM 1 FROM public.ocs_importado WHERE id = _oc_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: oc' USING ERRCODE = 'P0002'; END IF;
  IF v_e2_achou THEN
    PERFORM public._grade_comprado_travar(ARRAY[v_e2_modelo], 'pi', ARRAY[_produto_id]);
    SELECT p.modelo_id INTO v_e2_modelo2 FROM public.produtos_importados p WHERE p.id = _produto_id AND p.tenant_id = v_tenant;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
    END IF;
    IF v_e2_modelo2 IS DISTINCT FROM v_e2_modelo THEN
      RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
    END IF;
  END IF;

  IF _produto_id IS NULL THEN
    -- (c) DESVINCULAR: OC de 1 item -> item.produto = NULL (legado). 2+ itens -> recusa.
    DECLARE v_n int; v_item uuid;
    BEGIN
      SELECT count(*) INTO v_n FROM public.ocs_importado_itens WHERE oc_id = _oc_id;
      IF v_n >= 2 THEN
        RAISE EXCEPTION 'oc_varios_produtos: abra a OC para tirar o produto' USING ERRCODE = 'P0001';
      END IF;
      SELECT id INTO v_item FROM public.ocs_importado_itens WHERE oc_id = _oc_id LIMIT 1;
      IF v_item IS NOT NULL THEN
        UPDATE public.ocs_importado_itens SET produto_importado_id = NULL, updated_at = now() WHERE id = v_item;
      END IF;
    END;
    RETURN;
  END IF;

  SELECT exists(SELECT 1 FROM public.produtos_importados WHERE id = _produto_id AND tenant_id = v_tenant FOR UPDATE) INTO v_ok;
  IF NOT v_ok THEN RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002'; END IF;

  DECLARE
    v_oc record; v_n int; v_item uuid; v_vu numeric; v_dp numeric; v_peso numeric; v_tr numeric; v_item_jsonb jsonb;
  BEGIN
    SELECT empresa_id, status, numero, coalesce(moeda_compra,'RMB') AS moeda_compra, nullif(moeda_intermediaria,'') AS moeda_inter
      INTO v_oc FROM public.ocs_importado WHERE id = _oc_id;
    SELECT count(*) INTO v_n FROM public.ocs_importado_itens WHERE oc_id = _oc_id;

    IF v_n = 1 THEN
      SELECT id INTO v_item FROM public.ocs_importado_itens WHERE oc_id = _oc_id AND produto_importado_id IS NULL LIMIT 1;
    END IF;

    IF v_item IS NOT NULL THEN
      -- (a) VINCULAR item avulso legado: o unico item (sem produto) recebe o produto; o produto herda valor/peso/transporte/desconto do item.
      SELECT valor_unitario_m1, desconto_pct, peso_kg, transporte_m2 INTO v_vu, v_dp, v_peso, v_tr
        FROM public.ocs_importado_itens WHERE id = v_item;
      UPDATE public.ocs_importado_itens SET produto_importado_id = _produto_id, updated_at = now() WHERE id = v_item;
      UPDATE public.produtos_importados SET valor_unitario_m1 = coalesce(v_vu,0), desconto_pct = coalesce(v_dp,0),
        peso_kg = coalesce(v_peso,0), transporte_m2 = coalesce(v_tr,0), updated_at = now()
        WHERE id = _produto_id AND tenant_id = v_tenant;
      -- [e2 grade] vincular avulso: a grade do pedido (item) vai para o produto e para o card; fora da proporcao recusa o vinculo; custo fechado, recebido ou item sem cores vinculam sem aplicar
      PERFORM public._grade_comprado_oc_para_produto('pi', v_item, 'Grade espelhada da OC ' || coalesce(v_oc.numero, ''));
    ELSE
      -- (b) ADICIONAR o produto como item NOVO. OC encomendada + mesmo fornecedor + MESMA MOEDA + passa pelos motivos.
      IF v_oc.status = 'recebido' THEN
        RAISE EXCEPTION 'oc_recebida_nao_adiciona: OC recebida nao aceita produtos novos' USING ERRCODE = 'P0001';
      END IF;
      IF v_oc.empresa_id IS DISTINCT FROM (SELECT empresa_id FROM public.produtos_importados WHERE id = _produto_id) THEN
        RAISE EXCEPTION 'fornecedor_diferente: o produto e de outro fornecedor' USING ERRCODE = 'P0001';
      END IF;
      IF v_oc.moeda_compra IS DISTINCT FROM coalesce((SELECT moeda_compra FROM public.produtos_importados WHERE id = _produto_id),'RMB')
         OR v_oc.moeda_inter IS DISTINCT FROM nullif((SELECT moeda_intermediaria FROM public.produtos_importados WHERE id = _produto_id),'') THEN
        RAISE EXCEPTION 'moeda_diferente: o produto tem moeda diferente da OC' USING ERRCODE = 'P0001';
      END IF;
      DECLARE v_mot text[]; BEGIN
        v_mot := public._oc_produto_motivos('pi', _produto_id);
        IF array_length(v_mot, 1) IS NOT NULL THEN
          RAISE EXCEPTION 'pedido_recusado: %: %', (SELECT nome FROM public.produtos_importados WHERE id = _produto_id),
            array_to_string(v_mot, ', ') USING ERRCODE = 'P0001';
        END IF;
      END;
      v_item_jsonb := public._oci_item_de_produto(v_tenant, _produto_id);
      INSERT INTO public.ocs_importado_itens (
        tenant_id, oc_id, ordem, produto_importado_id, nome_produto, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        ref_fornecedor, composicao, grade_proporcao, grade_detalhe, variantes, qtd_total, valor_unitario_m1, peso_kg, transporte_m2,
        desconto_pct, valor_bruto, valor_total_desconto, valor_unitario_real, custo_unitario_landed_real)
      VALUES (
        v_tenant, _oc_id, coalesce((SELECT max(ordem) FROM public.ocs_importado_itens WHERE oc_id = _oc_id), 0) + 1,
        _produto_id, v_item_jsonb->>'nome_produto', nullif(v_item_jsonb->>'grupo_id','')::uuid, nullif(v_item_jsonb->>'categoria_id','')::uuid,
        nullif(v_item_jsonb->>'subcategoria1_id','')::uuid, nullif(v_item_jsonb->>'subcategoria2_id','')::uuid,
        v_item_jsonb->>'ref_fornecedor', v_item_jsonb->>'composicao', coalesce(v_item_jsonb->'grade_proporcao','{}'::jsonb),
        coalesce(v_item_jsonb->'grade_detalhe','{}'::jsonb), coalesce(v_item_jsonb->'variantes','[]'::jsonb),
        coalesce((v_item_jsonb->>'qtd_total')::int, 0), coalesce((v_item_jsonb->>'valor_unitario_m1')::numeric, 0),
        coalesce((v_item_jsonb->>'peso_kg')::numeric, 0), coalesce((v_item_jsonb->>'transporte_m2')::numeric, 0),
        coalesce((v_item_jsonb->>'desconto_pct')::numeric, 0), coalesce((v_item_jsonb->>'valor_bruto')::numeric, 0),
        coalesce((v_item_jsonb->>'valor_total_desconto')::numeric, 0), coalesce((v_item_jsonb->>'valor_unitario_real')::numeric, 0), 0);
    END IF;

    -- cambio/landed por item + UPDATE unico do cabecalho + parcelas (idempotente).
    PERFORM public._imp_recalcular_landed_real_oc(_oc_id);
    PERFORM public._oci_aplicar_derivados(_oc_id);
    PERFORM public._gerar_parcelas_importado(_oc_id);
    PERFORM public._imp_recomputar_precos_modelo(_produto_id);
  END;
END $function$;

CREATE OR REPLACE FUNCTION public._reabrir_custo_core(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  m record;
  v_e2_fam text;        -- [e2 grade] familia e produto do card, o pedido e o item que manda na grade
  v_e2_prod uuid;
  v_e2_fam2 text;
  v_e2_prod2 uuid;
  v_e2_oc uuid;
  v_e2_item uuid;
  v_e2_num text;
  v_e2_dono jsonb;
  v_e2_dono2 jsonb;
  v_e2_r jsonb;         -- [e2 grade] T4-c5: retorno do espelho da OC, o que vai em grade_oc, e o codigo da recusa que virou aviso
  v_e2_grade jsonb;
  v_e2_st text;
  v_e2_msg text;
  v_e2_cod text;
BEGIN
  -- [e2 grade] card COMPRADO (revenda/importado) DA LOJA cujo produto tem item de OC: ordem unica de travas (cabecalho da OC, card, CAD, card, produto) ANTES do FOR UPDATE do card; o item e lido de novo depois da trava
  -- (mudou = outra pessoa mexeu). Card interno, sem produto ou sem OC: nada disto roda e o texto de hoje vale.
  IF EXISTS (SELECT 1 FROM public.modelos x WHERE x.id = _modelo_id AND x.tenant_id = v_tenant AND x.origem IN ('revenda', 'importado')) THEN
    SELECT f.familia, f.produto_id INTO v_e2_fam, v_e2_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
    IF v_e2_prod IS NOT NULL THEN
      v_e2_dono := public._grade_comprado_dono(v_e2_fam, v_e2_prod);
      v_e2_item := nullif(v_e2_dono ->> 'item_id', '')::uuid;
      v_e2_oc := nullif(v_e2_dono ->> 'oc_id', '')::uuid;
      IF v_e2_item IS NOT NULL THEN
        IF v_e2_fam = 'pa' THEN
          PERFORM 1 FROM public.ocs_p_acabado o WHERE o.id = v_e2_oc AND o.tenant_id = v_tenant FOR UPDATE;
        ELSE
          PERFORM 1 FROM public.ocs_importado o WHERE o.id = v_e2_oc AND o.tenant_id = v_tenant FOR UPDATE;
        END IF;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'nao_encontrado: oc' USING ERRCODE = 'P0002';
        END IF;
        PERFORM public._grade_comprado_travar_card(_modelo_id);
        SELECT f.familia, f.produto_id INTO v_e2_fam2, v_e2_prod2 FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
        v_e2_dono2 := CASE WHEN v_e2_prod2 IS NOT NULL THEN public._grade_comprado_dono(v_e2_fam2, v_e2_prod2) END;
        IF (v_e2_fam2, v_e2_prod2) IS DISTINCT FROM (v_e2_fam, v_e2_prod) OR nullif(v_e2_dono2 ->> 'item_id', '')::uuid IS DISTINCT FROM v_e2_item THEN
          RAISE EXCEPTION 'conflito_versao: oc' USING ERRCODE = 'P0409';
        END IF;
        v_e2_num := v_e2_dono2 ->> 'oc_numero';
      END IF;
    END IF;
  END IF;
  SELECT id, custo_fechado_em, preco_varejo_fechado_em, preco_atacado_fechado_em INTO m
    FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  IF m.custo_fechado_em IS NOT NULL OR m.preco_varejo_fechado_em IS NOT NULL OR m.preco_atacado_fechado_em IS NOT NULL THEN
    UPDATE public.modelos SET
        custo_fechado_em = NULL, custo_fechado_por_nome = NULL,
        preco_varejo_fechado_em = NULL, preco_varejo_fechado_por_nome = NULL,
        preco_atacado_fechado_em = NULL, preco_atacado_fechado_por_nome = NULL
      WHERE id = m.id;
  END IF;
  -- [e2 grade] o custo ESTAVA fechado e agora abre: a grade do pedido (OC) manda no produto e no card (E-d3), inclusive com o item recebido (a grade real nunca e tocada); sem OC fica como sempre.
  -- T4-c5: reabrir o custo NUNCA falha por causa da grade da OC. Card LACRADO (lido sob trava, mesmo criterio dos gatilhos): pula (pulou = lacrado; o gatilho adiado do lacre so rodaria no COMMIT, por isso o pulo e previo).
  -- Outra recusa do espelho: o espelho roda num sub-bloco que desfaz so ele; o custo reabre e o retorno traz grade_oc = {aplicou false, motivo <codigo>} + 1 aviso na Auditoria com o autor.
  -- So viram aviso as recusas de NEGOCIO da grade (lista fechada abaixo, SQLSTATE + codigo antes do ':'); conflito de versao (P0409), deadlock (40P01), tempo de trava, falta de posse/permissao (42501 grade_comprado_sem_posse) e qualquer outro erro SOBEM.
  IF m.custo_fechado_em IS NOT NULL AND v_e2_item IS NOT NULL THEN
    IF coalesce((v_e2_dono2 ->> 'lacrado')::boolean, false) THEN
      v_e2_grade := jsonb_build_object('aplicou', false, 'pulou', 'lacrado');
    ELSE
      BEGIN
        v_e2_r := public._grade_comprado_oc_para_produto(v_e2_fam, v_e2_item, 'Grade espelhada da OC ' || coalesce(v_e2_num, '') || ' (custo reaberto)', true);
        v_e2_grade := jsonb_build_object('aplicou', coalesce((v_e2_r ->> 'aplicou')::boolean, false), 'pulou', v_e2_r -> 'pulou');
      EXCEPTION WHEN SQLSTATE 'P0001' OR SQLSTATE '42501' THEN
        GET STACKED DIAGNOSTICS v_e2_st = RETURNED_SQLSTATE, v_e2_msg = MESSAGE_TEXT;
        v_e2_cod := btrim(split_part(v_e2_msg, ':', 1));
        IF NOT ((v_e2_st = 'P0001' AND v_e2_cod = ANY (ARRAY['grade_fora_proporcao', 'grade_grupo_diferente', 'grade_linhas_invalidas', 'grade_linha_invalida', 'grade_cor_sem_variante', 'grade_total_invalido',
                                                              'grade_nao_fecha', 'grade_pc_so_interno', 'grade_incoerente_invalido', 'sobra_nao_confirmada', 'loja_diferente']))
             OR (v_e2_st = '42501' AND v_e2_cod = ANY (ARRAY['integracao_travado', 'lacrado_grade_travada']))) THEN
          RAISE;
        END IF;
        v_e2_grade := jsonb_build_object('aplicou', false, 'motivo', v_e2_cod);
      END;
      IF v_e2_grade ? 'motivo' THEN
        -- o aviso fica FORA do sub-bloco (o desfazer nao o leva): autor e hora pelo registro da casa; a chave nao tem palavra de dinheiro e o valor e so o codigo (visivel a quem nao ve custo)
        PERFORM public._audit_acao('editou', CASE WHEN v_e2_fam = 'pa' THEN 'Produto Acabado' ELSE 'Produto Importado' END,
                                   CASE WHEN v_e2_fam = 'pa' THEN 'produtos_acabados' ELSE 'produtos_importados' END, v_e2_prod, v_tenant,
                                   'Grade da OC ' || coalesce(v_e2_num, '') || ' nao aplicada ao reabrir o custo',
                                   jsonb_build_object('Aviso grade da OC', jsonb_build_object('para', v_e2_cod)));
      END IF;
    END IF;
  END IF;
  RETURN CASE WHEN v_e2_grade IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('grade_oc', v_e2_grade) END || (SELECT jsonb_build_object(
            'custo', jsonb_build_object('em', custo_fechado_em, 'por_nome', custo_fechado_por_nome),
            'preco_varejo', jsonb_build_object('em', preco_varejo_fechado_em, 'por_nome', preco_varejo_fechado_por_nome),
            'preco_atacado', jsonb_build_object('em', preco_atacado_fechado_em, 'por_nome', preco_atacado_fechado_por_nome))
            FROM public.modelos WHERE id = m.id);
END;
$function$;

CREATE OR REPLACE FUNCTION public._reabrir_lacrado_core(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  m record;
  v_ant text;
  v_e2_estava boolean := false;   -- [e2 grade] T4-p3: o lacre ESTAVA fechado e esta chamada o abriu
  v_e2_fam text;        -- [e2 grade] familia e produto do card, o pedido e o item que manda na grade
  v_e2_prod uuid;
  v_e2_fam2 text;
  v_e2_prod2 uuid;
  v_e2_oc uuid;
  v_e2_item uuid;
  v_e2_num text;
  v_e2_dono jsonb;
  v_e2_dono2 jsonb;
  v_e2_r jsonb;         -- [e2 grade] T4-c5: retorno do espelho da OC, o que vai em grade_oc, e o codigo da recusa que virou aviso
  v_e2_grade jsonb;
  v_e2_st text;
  v_e2_msg text;
  v_e2_cod text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  -- [e2 grade] card COMPRADO (revenda/importado) DA LOJA cujo produto tem item de OC: ordem unica de travas (cabecalho da OC, card, CAD, card, produto) ANTES do FOR UPDATE do card; o item e lido de novo depois da trava
  -- (mudou = outra pessoa mexeu). Card interno, sem produto ou sem OC: nada disto roda e o texto de hoje vale.
  IF EXISTS (SELECT 1 FROM public.modelos x WHERE x.id = _modelo_id AND x.tenant_id = v_tenant AND x.origem IN ('revenda', 'importado')) THEN
    SELECT f.familia, f.produto_id INTO v_e2_fam, v_e2_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
    IF v_e2_prod IS NOT NULL THEN
      v_e2_dono := public._grade_comprado_dono(v_e2_fam, v_e2_prod);
      v_e2_item := nullif(v_e2_dono ->> 'item_id', '')::uuid;
      v_e2_oc := nullif(v_e2_dono ->> 'oc_id', '')::uuid;
      IF v_e2_item IS NOT NULL THEN
        IF v_e2_fam = 'pa' THEN
          PERFORM 1 FROM public.ocs_p_acabado o WHERE o.id = v_e2_oc AND o.tenant_id = v_tenant FOR UPDATE;
        ELSE
          PERFORM 1 FROM public.ocs_importado o WHERE o.id = v_e2_oc AND o.tenant_id = v_tenant FOR UPDATE;
        END IF;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'nao_encontrado: oc' USING ERRCODE = 'P0002';
        END IF;
        PERFORM public._grade_comprado_travar_card(_modelo_id);
        SELECT f.familia, f.produto_id INTO v_e2_fam2, v_e2_prod2 FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
        v_e2_dono2 := CASE WHEN v_e2_prod2 IS NOT NULL THEN public._grade_comprado_dono(v_e2_fam2, v_e2_prod2) END;
        IF (v_e2_fam2, v_e2_prod2) IS DISTINCT FROM (v_e2_fam, v_e2_prod) OR nullif(v_e2_dono2 ->> 'item_id', '')::uuid IS DISTINCT FROM v_e2_item THEN
          RAISE EXCEPTION 'conflito_versao: oc' USING ERRCODE = 'P0409';
        END IF;
        v_e2_num := v_e2_dono2 ->> 'oc_numero';
      END IF;
    END IF;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  PERFORM pg_advisory_xact_lock(hashtext(c.id::text)) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;
  SELECT id, lacrado, custo_fechado_em INTO m FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  IF m.lacrado THEN
    v_ant := current_setting('app.lacrado_rpc', true);
    PERFORM set_config('app.lacrado_rpc', 'on', true);
    UPDATE public.modelos SET lacrado = false, lacrado_em = NULL, lacrado_por_nome = NULL WHERE id = m.id;
    PERFORM set_config('app.lacrado_rpc', coalesce(v_ant, ''), true);
    v_e2_estava := true;
  END IF;
  -- [e2 grade] T4-p3: o lacre acabou de abrir e o custo esta aberto: a grade do pedido (OC) que ficou congelada pelo lacre chega ao produto e ao card (mesma regra do reabrir custo, T4-c5): o espelho roda num sub-bloco que desfaz so ele,
  -- a recusa de NEGOCIO da grade (lista fechada) vira grade_oc = {aplicou false, motivo <codigo>} + 1 aviso na Auditoria com o autor; conflito de versao, deadlock, tempo de trava, permissao e qualquer outro erro SOBEM. Custo fechado: nao chama.
  IF v_e2_estava AND m.custo_fechado_em IS NULL AND v_e2_item IS NOT NULL THEN
      BEGIN
        v_e2_r := public._grade_comprado_oc_para_produto(v_e2_fam, v_e2_item, 'Grade espelhada da OC ' || coalesce(v_e2_num, '') || ' (lacre reaberto)', true);
        v_e2_grade := jsonb_build_object('aplicou', coalesce((v_e2_r ->> 'aplicou')::boolean, false), 'pulou', v_e2_r -> 'pulou');
      EXCEPTION WHEN SQLSTATE 'P0001' OR SQLSTATE '42501' THEN
        GET STACKED DIAGNOSTICS v_e2_st = RETURNED_SQLSTATE, v_e2_msg = MESSAGE_TEXT;
        v_e2_cod := btrim(split_part(v_e2_msg, ':', 1));
        IF NOT ((v_e2_st = 'P0001' AND v_e2_cod = ANY (ARRAY['grade_fora_proporcao', 'grade_grupo_diferente', 'grade_linhas_invalidas', 'grade_linha_invalida', 'grade_cor_sem_variante', 'grade_total_invalido',
                                                              'grade_nao_fecha', 'grade_pc_so_interno', 'grade_incoerente_invalido', 'sobra_nao_confirmada', 'loja_diferente']))
             OR (v_e2_st = '42501' AND v_e2_cod = ANY (ARRAY['integracao_travado', 'lacrado_grade_travada']))) THEN
          RAISE;
        END IF;
        v_e2_grade := jsonb_build_object('aplicou', false, 'motivo', v_e2_cod);
      END;
    IF v_e2_grade ? 'motivo' THEN
      -- o aviso fica FORA do sub-bloco (o desfazer nao o leva): autor e hora pelo registro da casa; a chave nao tem palavra de dinheiro e o valor e so o codigo (visivel a quem nao ve custo)
      PERFORM public._audit_acao('editou', CASE WHEN v_e2_fam = 'pa' THEN 'Produto Acabado' ELSE 'Produto Importado' END,
                                 CASE WHEN v_e2_fam = 'pa' THEN 'produtos_acabados' ELSE 'produtos_importados' END, v_e2_prod, v_tenant,
                                 'Grade da OC ' || coalesce(v_e2_num, '') || ' nao aplicada ao reabrir o lacre',
                                 jsonb_build_object('Aviso grade da OC', jsonb_build_object('para', v_e2_cod)));
    END IF;
  END IF;
  RETURN CASE WHEN v_e2_grade IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('grade_oc', v_e2_grade) END || (SELECT jsonb_build_object('lacrado', lacrado, 'em', lacrado_em, 'por_nome', lacrado_por_nome, 'rev', rev)
            FROM public.modelos WHERE id = m.id);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public._grade_comprado_item_foto(jsonb, jsonb, jsonb, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_oc_para_produto(text, uuid, text, boolean) FROM PUBLIC, anon, authenticated;

-- Pos-condicao: md5 de cada funcao, ACL das redefinidas igual a de antes, novas DEFINER com search_path = public e EXECUTE fechado para PUBLIC, anon e authenticated (inv. 9)
DO $pos$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)', '1b665d371106aaeb574364cb8e8d5397'),
      ('public._salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)', '83deb9b5974778bde7aa834317fcb12d'),
      ('public._vincular_oc_p_acabado_core(uuid,uuid)', 'da612d20909589fc28b17a9a3db10e58'),
      ('public._vincular_oc_importado_core(uuid,uuid)', '64210d182ed3bd7dd911a8cd37ac7337'),
      ('public._reabrir_custo_core(uuid)', '2196c9f51c9a952ac090efb2afdac39b'),
      ('public._reabrir_lacrado_core(uuid)', '1f5ffa44ac136670135e0aabc77716bd')) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9974_pos: % nao ficou no texto esperado', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF coalesce((SELECT string_agg(x.sig || '=' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(x.sig)), ''), E'\n' ORDER BY x.sig)
         FROM (VALUES
      ('public._salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)'),
      ('public._salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)'),
      ('public._vincular_oc_p_acabado_core(uuid,uuid)'),
      ('public._vincular_oc_importado_core(uuid,uuid)'),
      ('public._reabrir_custo_core(uuid)'),
      ('public._reabrir_lacrado_core(uuid)')) AS x(sig)), '') IS DISTINCT FROM coalesce(current_setting('e2g9974.acl', true), '') THEN
    RAISE EXCEPTION 'e2g9974_pos: a ACL das funcoes redefinidas mudou' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_item_foto(jsonb,jsonb,jsonb,integer)', 'cf597db25b1ef389e88c6a3696430953'),
      ('public._grade_comprado_oc_para_produto(text,uuid,text,boolean)', '223211bef9699d6afc3d2e229e908a12')) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9974_pos: % nao ficou no texto esperado', f.sig USING ERRCODE = 'P0001';
    END IF;
    IF NOT (SELECT p.prosecdef AND p.proconfig::text = '{search_path=public}' FROM pg_proc p WHERE p.oid = to_regprocedure(f.sig)) THEN
      RAISE EXCEPTION 'e2g9974_pos: % sem DEFINER ou sem search_path = public', f.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('public', to_regprocedure(f.sig), 'EXECUTE')
       OR has_function_privilege('anon', to_regprocedure(f.sig), 'EXECUTE')
       OR has_function_privilege('authenticated', to_regprocedure(f.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'e2g9974_pos: % ficou com EXECUTE aberto (inv. 9)', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
