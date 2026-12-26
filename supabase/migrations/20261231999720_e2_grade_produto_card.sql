-- E2: GRADE DO PRODUTO ACABADO/IMPORTADO <-> CARD EM MAO DUPLA (Deploy E, parte d) - Tarefa 2: produto -> card e Explosao (20261231999720).
-- GERADA por .superpowers/sdd/2026-12-26-grade-pa-pi/mig/gerar-e2.mjs (alvo 720) a partir do texto VIVO (pg_get_functiondef) da copia - NUNCA editar os corpos a mao (mude o gerador e gere de novo).
-- O QUE FAZ: 6 funcoes internas NOVAS (EXECUTE fechado) + 9 funcoes REDEFINIDAS (texto vivo + trocas exatas):
--   novas: _grade_comprado_explosao_difere, _grade_comprado_diff, _grade_comprado_explosao, _grade_comprado_produto_foto, _grade_comprado_exige_livre, _grade_comprado_produto_para_card.
--   Produto -> card: salvar o produto (os 2 nucleos e o ramo "complementar" de importar_produto_linha) que MUDA a grade (cores, quantidade total ou proporcao) passa a (1) recusar com
--     P0001 'grade_pela_oc: <numero da OC>' (pedido encomendado: a OC manda) ou 'grade_real_existe' (recebido ou controle de qualidade confirmado) - o resto do produto salva -, e
--     (2) sem OC/recebimento, gravar a mesma grade no card pela gravacao unica (so a diferenca; Programada preservada; lacrado e custo fechado herdados dos gatilhos), levar a planejada e a
--     real provisoria para a Explosao NAO enviada e deixar 1 evento na Auditoria (autor, motivo, antes/depois por cor e tamanho). Produto que nao mudou a grade (ex.: so o nome) nao toca no card.
--   O nucleo do Importado passa a exigir soma das cores = quantidade total (como o Produto Acabado). Os 4 wrappers, o preco+produto e o importar travam pela ordem unica (card, CAD, card, produto).
--   Explosao ja enviada ao PCP (P2): o espelho NAO mexe; o Salvar da Explosao conta a diferenca como mudanca de baixa e, confirmando, leva a grade (a planejada e a real provisoria, 2 registros na Auditoria com a chave da casa 'Grade v<n> <tamanho>') antes de refazer a baixa.
-- TRAVAS / JANELA: so CREATE OR REPLACE FUNCTION (sem trava de tabela). Qualquer horario; banco ANTES do site. Aceita cada funcao redefinida no ANTES ou no DEPOIS (idempotente).
-- VOLTA: supabase/rollback/20261231999720_e2_grade_produto_card_down.sql (FREIO: devolve os 9 textos de ANTES; as novas ficam inertes) e supabase/rollback/20261231999720_e2_grade_produto_card_down_drop.sql (apaga as novas; exige SET app.confirmo_apagar_e2_grade='sim'). LIFO: antes da 999710_down.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public.salvar_produto_acabado(uuid,jsonb,jsonb)
--     ANTES  7bcc5588010aa5a69381125e1a702f47
--     DEPOIS 12c4f8fbdc620871bb7b6bbedabc58a4
--   public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)
--     ANTES  d7ddc947bf1b6f5dac71047e9c6ac1a1
--     DEPOIS a36946c6782c9fbf9a237c5f02d1ff1c
--   public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)
--     ANTES  75c7c3692f3c5cc2a9401532d37c952b
--     DEPOIS c5c35ad97f4fc5dacea074efda618c04
--   public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)
--     ANTES  4508a20893864993bbb40b9d6765b3f6
--     DEPOIS 09bd2e9dfb84de6bc98971b1c7c9a06a
--   public._salvar_produto_acabado_com_preco_core(uuid,jsonb,jsonb,integer,jsonb)
--     ANTES  7f998632f702dd5ba276d1ddebe9f245
--     DEPOIS 4e60caec376022b368ff60e59b4082fc
--   public._salvar_produto_acabado_core(uuid,jsonb,jsonb)
--     ANTES  dfe00a468a421b75e84a3c7f092fff24
--     DEPOIS 56b6973824abe1deced20d8b023d5442
--   public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)
--     ANTES  cdab275333f699b98b7a1380ce780a6e
--     DEPOIS bed58cba6d0781a23d6803d4e2163535
--   public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)
--     ANTES  2f9cba23c715142a5dabceec885e49ed
--     DEPOIS dcf34d609f5c62dc5706981e026243ac
--   public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)
--     ANTES  e88bbaacbe0f36571dcbb9ab826dfe97
--     DEPOIS 5ae9379a08a446a1c13ad3a1f6c2a3c6
--   public._grade_comprado_explosao_difere(uuid)   NOVA 2cde629e74fe8d25b60e4ed52dda5241
--   public._grade_comprado_diff(jsonb,jsonb)   NOVA f41be9c8af4c7209661a60226446bfe0
--   public._grade_comprado_explosao(uuid,boolean)   NOVA 0e06df5333b68377e205775fa483e816
--   public._grade_comprado_produto_foto(text,uuid)   NOVA def694a70e25f99b725d0b0aed52456f
--   public._grade_comprado_exige_livre(text,uuid)   NOVA 29d0737fedaa4351c6fd3eed26edb36e
--   public._grade_comprado_produto_para_card(text,uuid,text)   NOVA fd1b674f89ded2afbb654f0dae6990ce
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
      ('public._grade_comprado_travar(uuid[],text,uuid[])', '94c7861e896800225a44483c124ff6ba')) AS t(sig, md5) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9972_dep: % com md5 inesperado (%) - aplique antes a 999710', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public._e1_grade_gravar(uuid,jsonb,jsonb,text)') IS NULL OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'e2g9972_dep: gravacao unica da grade ou registro de auditoria ausente' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public.salvar_produto_acabado(uuid,jsonb,jsonb)', '7bcc5588010aa5a69381125e1a702f47', '12c4f8fbdc620871bb7b6bbedabc58a4'),
      ('public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)', 'd7ddc947bf1b6f5dac71047e9c6ac1a1', 'a36946c6782c9fbf9a237c5f02d1ff1c'),
      ('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)', '75c7c3692f3c5cc2a9401532d37c952b', 'c5c35ad97f4fc5dacea074efda618c04'),
      ('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)', '4508a20893864993bbb40b9d6765b3f6', '09bd2e9dfb84de6bc98971b1c7c9a06a'),
      ('public._salvar_produto_acabado_com_preco_core(uuid,jsonb,jsonb,integer,jsonb)', '7f998632f702dd5ba276d1ddebe9f245', '4e60caec376022b368ff60e59b4082fc'),
      ('public._salvar_produto_acabado_core(uuid,jsonb,jsonb)', 'dfe00a468a421b75e84a3c7f092fff24', '56b6973824abe1deced20d8b023d5442'),
      ('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)', 'cdab275333f699b98b7a1380ce780a6e', 'bed58cba6d0781a23d6803d4e2163535'),
      ('public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)', '2f9cba23c715142a5dabceec885e49ed', 'dcf34d609f5c62dc5706981e026243ac'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'e88bbaacbe0f36571dcbb9ab826dfe97', '5ae9379a08a446a1c13ad3a1f6c2a3c6')) AS t(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS NULL OR v NOT IN (f.antes, f.depois) THEN
      RAISE EXCEPTION 'e2g9972_fn: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_explosao_difere(uuid)', '2cde629e74fe8d25b60e4ed52dda5241'),
      ('public._grade_comprado_diff(jsonb,jsonb)', 'f41be9c8af4c7209661a60226446bfe0'),
      ('public._grade_comprado_explosao(uuid,boolean)', '0e06df5333b68377e205775fa483e816'),
      ('public._grade_comprado_produto_foto(text,uuid)', 'def694a70e25f99b725d0b0aed52456f'),
      ('public._grade_comprado_exige_livre(text,uuid)', '29d0737fedaa4351c6fd3eed26edb36e'),
      ('public._grade_comprado_produto_para_card(text,uuid,text)', 'fd1b674f89ded2afbb654f0dae6990ce')) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION 'e2g9972_nova: % ja existe com texto inesperado (md5 %)', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- a ACL das funcoes redefinidas (wrappers com EXECUTE para authenticated; nucleos sem) tem de sair igual: foto de antes
  PERFORM set_config('e2g9972.acl', coalesce((SELECT string_agg(x.sig || '=' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(x.sig)), ''), E'\n' ORDER BY x.sig)
         FROM (VALUES
      ('public.salvar_produto_acabado(uuid,jsonb,jsonb)'),
      ('public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)'),
      ('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)'),
      ('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)'),
      ('public._salvar_produto_acabado_com_preco_core(uuid,jsonb,jsonb,integer,jsonb)'),
      ('public._salvar_produto_acabado_core(uuid,jsonb,jsonb)'),
      ('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)'),
      ('public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)')) AS x(sig)), ''), true);
END
$guarda$;

CREATE OR REPLACE FUNCTION public._grade_comprado_explosao_difere(_cad_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_modelo uuid;
  v_env boolean;
  v_fam text;
  v_prod uuid;
BEGIN
  -- verdadeiro so em card comprado, com a Explosao ja enviada ao PCP, fora do estado real, quando a grade planejada da Explosao difere da do card (formas canonicas)
  SELECT c.modelo_id, coalesce(c.enviado_corte, false) INTO v_modelo, v_env FROM public.cad c WHERE c.id = _cad_id;
  IF v_modelo IS NULL OR NOT v_env THEN
    RETURN false;
  END IF;
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(v_modelo) f LIMIT 1;
  IF v_prod IS NULL OR (public._grade_comprado_dono(v_fam, v_prod) ->> 'estado') = 'real' THEN
    RETURN false;
  END IF;
  RETURN coalesce((SELECT jsonb_object_agg(x.vn::text, x.g)
                     FROM (SELECT cg.variante_numero AS vn, public._grade_comprado_canon(cg.grades_planejadas) AS g FROM public.cad_grades cg WHERE cg.cad_id = _cad_id) x
                    WHERE x.g <> '{}'::jsonb), '{}'::jsonb)
         IS DISTINCT FROM
         coalesce((SELECT jsonb_object_agg(y.vn::text, y.g)
                     FROM (SELECT mg.variante_numero AS vn, public._grade_comprado_canon(mg.grades) AS g FROM public.modelo_grades mg WHERE mg.modelo_id = v_modelo) y
                    WHERE y.g <> '{}'::jsonb), '{}'::jsonb);
END
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_diff(_antes jsonb, _depois jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- diferenca entre duas fotos da grade ({numero da cor: {"g": {tamanho: quantidade}}}) no formato do registro de auditoria da casa: 'Grade v<n> <tamanho>' -> {de, para}; so o que mudou.
  -- A chave segue o padrao que a Auditoria mostra a quem nao ve custo (quantidade de grade nao e dado de custo): nada de nome de cor na chave.
  RETURN coalesce((
    WITH a AS (
      SELECT e.key::integer AS vn, g.key AS tam, g.value AS n
        FROM jsonb_each(coalesce(_antes, '{}'::jsonb)) e CROSS JOIN LATERAL jsonb_each(public._grade_comprado_canon(e.value -> 'g')) g),
    d AS (
      SELECT e.key::integer AS vn, g.key AS tam, g.value AS n
        FROM jsonb_each(coalesce(_depois, '{}'::jsonb)) e CROSS JOIN LATERAL jsonb_each(public._grade_comprado_canon(e.value -> 'g')) g),
    u AS (
      SELECT coalesce(d.vn, a.vn) AS vn, coalesce(d.tam, a.tam) AS tam, a.n AS de, d.n AS para
        FROM a FULL JOIN d ON d.vn = a.vn AND d.tam = a.tam)
    SELECT jsonb_object_agg(
             'Grade v' || u.vn || ' ' || CASE WHEN position('|' in u.tam) > 0 THEN split_part(u.tam, '|', 2) ELSE u.tam END,
             jsonb_strip_nulls(jsonb_build_object('de', u.de, 'para', u.para)))
      FROM u WHERE u.de IS DISTINCT FROM u.para), '{}'::jsonb);
END
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_explosao(_modelo_id uuid, _confirmado boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cad uuid;
  v_tenant uuid;
  v_env boolean;
  v_fam text;
  v_prod uuid;
  v_cq boolean;
  v_mudou boolean := false;
  v_p0 jsonb;
  v_r0 jsonb;
  v_d jsonb;
  r record;
BEGIN
  -- espelha a grade do card comprado na grade da Explosao (cad_grades): planejada = linhas do card; a real provisoria acompanha SO enquanto o controle de qualidade nao esta confirmado.
  -- Sem Explosao, sem produto ou no estado real: nao faz nada. Explosao ja enviada ao PCP: so grava com _confirmado (quem salva a Explosao confirma); o espelho comum chama sem ele.
  -- Nunca recalcula etiquetas nem aviamentos da Explosao. O que mudou na planejada e na real provisoria fica na Auditoria em DOIS registros separados (chave da casa 'Grade v<n> <tamanho>').
  SELECT c.id, coalesce(c.enviado_corte, false), c.tenant_id INTO v_cad, v_env, v_tenant FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.created_at, c.id LIMIT 1;
  IF v_cad IS NULL THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF v_prod IS NULL OR (public._grade_comprado_dono(v_fam, v_prod) ->> 'estado') = 'real' THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  IF v_env AND NOT coalesce(_confirmado, false) THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  v_cq := EXISTS (SELECT 1 FROM public.controle_qualidade q WHERE q.cad_id = v_cad AND q.status = 'confirmado');
  SELECT coalesce(jsonb_object_agg(k.variante_numero::text, jsonb_build_object('g', k.grades_planejadas)), '{}'::jsonb),
         coalesce(jsonb_object_agg(k.variante_numero::text, jsonb_build_object('g', k.grades_reais)), '{}'::jsonb)
    INTO v_p0, v_r0 FROM public.cad_grades k WHERE k.cad_id = v_cad;
  FOR r IN
    SELECT coalesce(mg.variante_numero, cg.variante_numero) AS vn, mg.grades AS g, mg.soma AS t,
           cg.id AS cg_id, cg.grades_planejadas AS gp, cg.grades_reais AS gr, cg.grade_total_planejada AS tp, cg.grade_total_real AS tr
      FROM (SELECT m.variante_numero, m.grades,
                   (SELECT coalesce(sum((e.value #>> '{}')::numeric), 0)::integer FROM jsonb_each(public._grade_comprado_canon(m.grades)) e) AS soma
              FROM public.modelo_grades m
             WHERE m.modelo_id = _modelo_id AND public._grade_comprado_canon(m.grades) <> '{}'::jsonb) mg
      FULL JOIN (SELECT k.id, k.variante_numero, k.grades_planejadas, k.grades_reais, k.grade_total_planejada, k.grade_total_real
                   FROM public.cad_grades k WHERE k.cad_id = v_cad) cg ON cg.variante_numero = mg.variante_numero
     ORDER BY 1, cg.id
  LOOP
    IF r.g IS NULL THEN
      -- cor sem linha no card
      DELETE FROM public.cad_grades WHERE id = r.cg_id;
      v_mudou := true;
    ELSIF r.cg_id IS NULL THEN
      -- cor nova no card
      INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
      VALUES (v_cad, r.vn, r.g, CASE WHEN v_cq THEN NULL ELSE r.g END, r.t, CASE WHEN v_cq THEN NULL ELSE r.t END);
      v_mudou := true;
    ELSIF public._grade_comprado_canon(r.gp) IS DISTINCT FROM public._grade_comprado_canon(r.g) OR r.tp IS DISTINCT FROM r.t
          OR (NOT v_cq AND (public._grade_comprado_canon(r.gr) IS DISTINCT FROM public._grade_comprado_canon(r.g) OR r.tr IS DISTINCT FROM r.t)) THEN
      UPDATE public.cad_grades
         SET grades_planejadas = r.g, grade_total_planejada = r.t,
             grades_reais = CASE WHEN v_cq THEN grades_reais ELSE r.g END,
             grade_total_real = CASE WHEN v_cq THEN grade_total_real ELSE r.t END
       WHERE id = r.cg_id;
      v_mudou := true;
    END IF;
  END LOOP;
  IF v_mudou THEN
    -- registro 1: a grade planejada da Explosao
    SELECT coalesce(jsonb_object_agg(k.variante_numero::text, jsonb_build_object('g', k.grades_planejadas)), '{}'::jsonb) INTO v_d FROM public.cad_grades k WHERE k.cad_id = v_cad;
    v_d := public._grade_comprado_diff(v_p0, v_d);
    IF v_d <> '{}'::jsonb THEN
      PERFORM public._audit_acao('editou', 'Grade', 'cad_grades', _modelo_id, v_tenant,
        CASE WHEN v_env THEN 'Explosao enviada: grade planejada levada ao card (confirmado ao salvar a Explosao)' ELSE 'Explosao: grade planejada acompanhou o card' END, v_d);
    END IF;
    -- registro 2: a grade real provisoria da Explosao (so muda enquanto nao ha recebimento nem controle de qualidade confirmado)
    SELECT coalesce(jsonb_object_agg(k.variante_numero::text, jsonb_build_object('g', k.grades_reais)), '{}'::jsonb) INTO v_d FROM public.cad_grades k WHERE k.cad_id = v_cad;
    v_d := public._grade_comprado_diff(v_r0, v_d);
    IF v_d <> '{}'::jsonb THEN
      PERFORM public._audit_acao('editou', 'Grade', 'cad_grades', _modelo_id, v_tenant,
        CASE WHEN v_env THEN 'Explosao enviada: grade real provisoria levada ao card (confirmado ao salvar a Explosao)' ELSE 'Explosao: grade real provisoria acompanhou o card' END, v_d);
    END IF;
  END IF;
  RETURN jsonb_build_object('mudou', v_mudou);
END
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_produto_foto(_familia text, _produto_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_q integer;
  v_p jsonb;
  v_v jsonb;
BEGIN
  -- retrato da grade gravada do produto: quantidade total, proporcao canonica e as variantes (ordem, cor, apelido, peso, quantidade); comparar dois retratos diz se a grade mudou
  IF _familia = 'pa' THEN
    SELECT p.qtd_total, p.grade_proporcao INTO v_q, v_p FROM public.produtos_acabados p WHERE p.id = _produto_id;
    SELECT coalesce(jsonb_agg(jsonb_build_array(pv.ordem, pv.cor_id, pv.cor_apelido_id, coalesce(pv.peso, 0), coalesce(pv.qtd, 0)) ORDER BY pv.ordem, pv.id), '[]'::jsonb)
      INTO v_v FROM public.produto_acabado_variantes pv WHERE pv.produto_acabado_id = _produto_id;
  ELSIF _familia = 'pi' THEN
    SELECT p.qtd_total, p.grade_proporcao INTO v_q, v_p FROM public.produtos_importados p WHERE p.id = _produto_id;
    SELECT coalesce(jsonb_agg(jsonb_build_array(pv.ordem, pv.cor_id, pv.cor_apelido_id, coalesce(pv.peso, 0), coalesce(pv.qtd, 0)) ORDER BY pv.ordem, pv.id), '[]'::jsonb)
      INTO v_v FROM public.produto_importado_variantes pv WHERE pv.produto_importado_id = _produto_id;
  ELSE
    RAISE EXCEPTION 'grade_comprado_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  RETURN jsonb_build_object('qtd_total', v_q, 'proporcao', public._grade_comprado_prop_canon(v_p), 'variantes', v_v);
END
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_exige_livre(_familia text, _produto_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_d jsonb;
BEGIN
  -- a grade so muda pelo produto e pelo card quando ninguem mais manda nela: com pedido encomendado manda a OC; com recebimento (ou controle de qualidade confirmado) existe a grade real
  v_d := public._grade_comprado_dono(_familia, _produto_id);
  IF (v_d ->> 'estado') = 'oc' THEN
    RAISE EXCEPTION 'grade_pela_oc: %', regexp_replace(coalesce(v_d ->> 'oc_numero', ''), '[^ -~]', '?', 'g') USING ERRCODE = 'P0001';
  ELSIF (v_d ->> 'estado') = 'real' THEN
    RAISE EXCEPTION 'grade_real_existe' USING ERRCODE = 'P0001';
  END IF;
END
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_produto_para_card(_familia text, _produto_id uuid, _motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_modelo uuid;
  v_tenant uuid;
  v_antes jsonb;
  v_depois jsonb;
  v_diff jsonb;
  v_cores text;
  v_ant jsonb;
BEGIN
  -- foto do produto de ANTES do Salvar: os nucleos a deixam numa configuracao da transacao so para esta chamada (a cor que saiu ja foi apagada das variantes e o nome dela vem daqui); consome e limpa
  v_ant := nullif(current_setting('app.e2g_foto_antes', true), '')::jsonb;
  PERFORM set_config('app.e2g_foto_antes', '', true);
  -- grava no card a grade do produto (so a diferenca, pela gravacao unica do card: Programada preservada, lacrado e custo fechado herdados dos gatilhos); se alguma linha mudou, a Explosao
  -- acompanha (quando pode) e fica 1 evento na Auditoria com o autor, o motivo e o antes/depois por cor e tamanho. Quem chama ja travou card e produto e ja conferiu quem manda na grade.
  IF _familia = 'pa' THEN
    SELECT p.modelo_id, p.tenant_id INTO v_modelo, v_tenant FROM public.produtos_acabados p WHERE p.id = _produto_id;
  ELSIF _familia = 'pi' THEN
    SELECT p.modelo_id, p.tenant_id INTO v_modelo, v_tenant FROM public.produtos_importados p WHERE p.id = _produto_id;
  ELSE
    RAISE EXCEPTION 'grade_comprado_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  IF v_modelo IS NULL THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  SELECT coalesce(jsonb_object_agg(mg.variante_numero::text, jsonb_build_object('g', mg.grades, 't', mg.grade_total)), '{}'::jsonb)
    INTO v_antes FROM public.modelo_grades mg WHERE mg.modelo_id = v_modelo;
  PERFORM public._e1_grade_gravar(v_modelo, public._grade_comprado_linhas_do_produto(_familia, _produto_id), NULL, 'recusa');
  SELECT coalesce(jsonb_object_agg(mg.variante_numero::text, jsonb_build_object('g', mg.grades, 't', mg.grade_total)), '{}'::jsonb)
    INTO v_depois FROM public.modelo_grades mg WHERE mg.modelo_id = v_modelo;
  IF v_antes IS NOT DISTINCT FROM v_depois THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  PERFORM public._grade_comprado_explosao(v_modelo);
  v_diff := public._grade_comprado_diff(v_antes, v_depois);
  IF v_diff <> '{}'::jsonb THEN
    -- nome das cores que mudaram, em texto (a chave da casa nao leva o nome da cor): ajuda a ler a Auditoria; texto passa para todos. A cor que SAIU nao esta mais nas variantes: o nome vem da foto de antes e leva "(saiu)".
    -- Variante que ficou mostra o estado de AGORA (sem cor, so v<n>), nunca o nome de antes. So conta cor e apelido da MESMA loja do produto: cor de outra loja nunca aparece pelo nome (cai em v<n>)
    SELECT string_agg('v' || x.vn || coalesce(' ' || x.nome, '') || CASE WHEN x.saiu THEN ' (saiu)' ELSE '' END, '; ' ORDER BY x.vn)
      INTO v_cores
      FROM (SELECT d.vn, CASE WHEN a.vn IS NULL THEN p.nome ELSE a.nome END AS nome, a.vn IS NULL AS saiu
              FROM (SELECT DISTINCT (substring(k from '^Grade v([0-9]+) '))::integer AS vn FROM jsonb_object_keys(v_diff) k) d
              LEFT JOIN (SELECT pv.ordem AS vn, nullif(concat_ws('/', c.nome, ap.nome), '') AS nome
                           FROM public.produto_acabado_variantes pv
                           LEFT JOIN public.cores c ON c.id = pv.cor_id AND c.tenant_id = v_tenant LEFT JOIN public.cores_apelido ap ON ap.id = pv.cor_apelido_id AND ap.tenant_id = v_tenant
                          WHERE _familia = 'pa' AND pv.produto_acabado_id = _produto_id
                         UNION ALL
                         SELECT pv.ordem, nullif(concat_ws('/', c.nome, ap.nome), '')
                           FROM public.produto_importado_variantes pv
                           LEFT JOIN public.cores c ON c.id = pv.cor_id AND c.tenant_id = v_tenant LEFT JOIN public.cores_apelido ap ON ap.id = pv.cor_apelido_id AND ap.tenant_id = v_tenant
                          WHERE _familia = 'pi' AND pv.produto_importado_id = _produto_id) a ON a.vn = d.vn
              LEFT JOIN (SELECT (e ->> 0)::integer AS vn, nullif(concat_ws('/', c.nome, ap.nome), '') AS nome
                           FROM jsonb_array_elements(coalesce(v_ant -> 'variantes', '[]'::jsonb)) e
                           LEFT JOIN public.cores c ON c.id = nullif(e ->> 1, '')::uuid AND c.tenant_id = v_tenant
                           LEFT JOIN public.cores_apelido ap ON ap.id = nullif(e ->> 2, '')::uuid AND ap.tenant_id = v_tenant) p ON p.vn = d.vn) x;
    IF v_cores IS NOT NULL THEN
      v_diff := v_diff || jsonb_build_object('Cores', jsonb_build_object('para', v_cores));
    END IF;
  END IF;
  PERFORM public._audit_acao('editou', 'Grade', 'modelo_grades', v_modelo, v_tenant, coalesce(nullif(btrim(_motivo), ''), 'Grade espelhada do produto'), v_diff);
  RETURN jsonb_build_object('mudou', true);
END
$function$;

CREATE OR REPLACE FUNCTION public.salvar_produto_acabado(_id uuid, _dados jsonb, _variantes jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_obrig jsonb;
  v_ret uuid;
  v_e2_mdl uuid;   -- [e2 grade]
  v_e2_mdl2 uuid;  -- [e2 grade]
begin
  if not public.tenant_module_enabled('produto_acabado') then
    raise exception 'Módulo Produto Acabado não habilitado para esta loja' using errcode = '42501';
  end if;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_acabado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_acabado', 'criacao_planejamento');
  -- [e2 grade] ordem unica de travas (card, CAD, card FOR UPDATE, produto FOR UPDATE): le o modelo_id SEM trava, trava pela base e le de novo (so produto da loja; outro modelo ou sumiu = recusa)
  IF _id IS NOT NULL AND EXISTS (SELECT 1 FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id()) THEN
    SELECT p.modelo_id INTO v_e2_mdl FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    PERFORM public._grade_comprado_travar(ARRAY[v_e2_mdl], 'pa', ARRAY[_id]);
    SELECT p.modelo_id INTO v_e2_mdl2 FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
    END IF;
    IF v_e2_mdl2 IS DISTINCT FROM v_e2_mdl THEN
      RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  -- [obrig 3B] campos obrigatorios: o produto e travado ANTES do card (a ordem do _core: produto -> card); a foto de antes e so do card ligado ao produto DESTA loja
  PERFORM 1 FROM public.produtos_acabados WHERE id = _id AND tenant_id = public.get_user_tenant_id() FOR UPDATE;
  v_obrig := public._obrig_antes(ARRAY(SELECT p.modelo_id FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id() AND p.modelo_id IS NOT NULL));
  v_ret := public._salvar_produto_acabado_core(_id, _dados, _variantes);
  PERFORM public._obrig_depois(v_obrig);
  return v_ret;
end;
$function$;

CREATE OR REPLACE FUNCTION public.salvar_produto_acabado(_id uuid, _dados jsonb, _variantes jsonb, _rev_base integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_rev int; v_obrig jsonb; v_ret uuid;
  v_e2_mdl uuid; v_e2_mdl2 uuid;  -- [e2 grade]
BEGIN
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'Módulo Produto Acabado não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_acabado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_acabado', 'criacao_planejamento');
  -- [e2 grade] ordem unica de travas (card, CAD, card FOR UPDATE, produto FOR UPDATE): le o modelo_id SEM trava, trava pela base e le de novo (so produto da loja; outro modelo ou sumiu = recusa)
  IF _id IS NOT NULL AND EXISTS (SELECT 1 FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id()) THEN
    SELECT p.modelo_id INTO v_e2_mdl FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    PERFORM public._grade_comprado_travar(ARRAY[v_e2_mdl], 'pa', ARRAY[_id]);
    SELECT p.modelo_id INTO v_e2_mdl2 FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
    END IF;
    IF v_e2_mdl2 IS DISTINCT FROM v_e2_mdl THEN
      RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
    END IF;
  END IF;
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

CREATE OR REPLACE FUNCTION public.salvar_produto_importado(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_obrig jsonb;
  v_ret uuid;
  v_e2_mdl uuid;   -- [e2 grade]
  v_e2_mdl2 uuid;  -- [e2 grade]
begin
  if not public.tenant_module_enabled('produto_importado') then
    raise exception 'Módulo Produto Importado não está ativo para esta loja.' using errcode = '42501';
  end if;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_importado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_importado', 'criacao_planejamento');
  -- [e2 grade] ordem unica de travas (card, CAD, card FOR UPDATE, produto FOR UPDATE): le o modelo_id SEM trava, trava pela base e le de novo (so produto da loja; outro modelo ou sumiu = recusa)
  IF _id IS NOT NULL AND EXISTS (SELECT 1 FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id()) THEN
    SELECT p.modelo_id INTO v_e2_mdl FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    PERFORM public._grade_comprado_travar(ARRAY[v_e2_mdl], 'pi', ARRAY[_id]);
    SELECT p.modelo_id INTO v_e2_mdl2 FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
    END IF;
    IF v_e2_mdl2 IS DISTINCT FROM v_e2_mdl THEN
      RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  -- [obrig 3B] campos obrigatorios: o produto e travado ANTES do card (a ordem do _core: produto -> card); a foto de antes e so do card ligado ao produto DESTA loja
  PERFORM 1 FROM public.produtos_importados WHERE id = _id AND tenant_id = public.get_user_tenant_id() FOR UPDATE;
  v_obrig := public._obrig_antes(ARRAY(SELECT p.modelo_id FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id() AND p.modelo_id IS NOT NULL));
  v_ret := public._salvar_produto_importado_core(_id, _dados, _variantes, _etapas);
  PERFORM public._obrig_depois(v_obrig);
  return v_ret;
end $function$;

CREATE OR REPLACE FUNCTION public.salvar_produto_importado(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb, _rev_base integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_rev int; v_obrig jsonb; v_ret uuid;
  v_e2_mdl uuid; v_e2_mdl2 uuid;  -- [e2 grade]
BEGIN
  IF NOT public.tenant_module_enabled('produto_importado') THEN
    RAISE EXCEPTION 'Módulo Produto Importado não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_importado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_importado', 'criacao_planejamento');
  -- [e2 grade] ordem unica de travas (card, CAD, card FOR UPDATE, produto FOR UPDATE): le o modelo_id SEM trava, trava pela base e le de novo (so produto da loja; outro modelo ou sumiu = recusa)
  IF _id IS NOT NULL AND EXISTS (SELECT 1 FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id()) THEN
    SELECT p.modelo_id INTO v_e2_mdl FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    PERFORM public._grade_comprado_travar(ARRAY[v_e2_mdl], 'pi', ARRAY[_id]);
    SELECT p.modelo_id INTO v_e2_mdl2 FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
    END IF;
    IF v_e2_mdl2 IS DISTINCT FROM v_e2_mdl THEN
      RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
    END IF;
  END IF;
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

CREATE OR REPLACE FUNCTION public._salvar_produto_acabado_com_preco_core(_id uuid, _dados jsonb, _variantes jsonb, _rev_base integer, _preco jsonb)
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
  v_e2_mdl uuid;  -- [e2 grade]
BEGIN
  -- 1. o produto (so o da loja de quem chama) e depois o card ligado a ele: a ordem do salvar de hoje. A forma de `_preco` e os portoes ja foram conferidos pelo wrapper, antes de qualquer trava.
  -- [e2 grade] ordem unica de travas (card, CAD, card FOR UPDATE, produto FOR UPDATE): le o modelo_id SEM trava e trava pela base ANTES da primeira trava do produto
  IF _id IS NOT NULL AND EXISTS (SELECT 1 FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id()) THEN
    SELECT p.modelo_id INTO v_e2_mdl FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    PERFORM public._grade_comprado_travar(ARRAY[v_e2_mdl], 'pa', ARRAY[_id]);
  END IF;
  SELECT pa.rev, pa.modelo_id, pa.markup_atacado, pa.markup_varejo INTO v_rev, v_modelo, v_mk_atacado, v_mk_varejo
    FROM public.produtos_acabados pa
   WHERE pa.id = _id AND pa.tenant_id = public.get_user_tenant_id()
     FOR UPDATE OF pa;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
  END IF;
  IF v_modelo IS DISTINCT FROM v_e2_mdl THEN
    RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';  -- [e2 grade] o card do produto mudou entre a leitura e a trava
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

CREATE OR REPLACE FUNCTION public._salvar_produto_acabado_core(_id uuid, _dados jsonb, _variantes jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid;
  v_id uuid;
  v_modelo_id uuid;
  v_grupo_id uuid;
  v_categoria_id uuid;
  v_sub1_id uuid;
  v_sub2_id uuid;
  v_nome text;
  v_qtd_total int;
  v_valor_unitario numeric;
  v_desconto_pct numeric;
  v_markup_atacado numeric;
  v_markup_varejo numeric;
  v_insumos numeric := 0;
  v_redistribuir boolean;
  v_soma_var int := 0;
  v_pesos jsonb := '{}'::jsonb;
  v_split jsonb := '{}'::jsonb;
  v_variantes_final jsonb := '[]'::jsonb;
  v_nome_final text;
  v_categoria_final uuid;
  v_sub1_final uuid;
  v_sub2_final uuid;
  v_nome_atual text;
  v_grupo_atual uuid;
  v_categoria_atual uuid;
  v_sub1_atual uuid;
  v_sub2_atual uuid;
  v_tem_oc boolean;
  v_tt text;  -- [tamanho-em v1]
  v_ordens_antes int[] := '{}'::int[];  -- [leves L8, sku #22]
  v_cat_tecido uuid;     -- [i3 v1]
  v_mat_aviamento uuid;  -- [i3 v1]
  v_linha uuid;          -- [pa-linha v1]
  v_status text;         -- [pa-linha v1]
  v_valor_unitario_atual numeric;  -- [fechamento 11.9]
  v_desconto_pct_atual numeric;    -- [fechamento 11.9]
  v_dist_antes jsonb;    -- [dist-pa-pi v1] {ordem::text: distribuicao} de ANTES (preserva chave ausente)
  v_e2_antes jsonb;      -- [e2 grade] retrato da grade gravada do produto ANTES deste Salvar
begin
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;
  v_tenant := public.get_user_tenant_id();
  if v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inativa ou sem tenant — operação não permitida' using errcode = '42501';
  end if;

  v_nome := nullif(_dados->>'nome', '');
  v_grupo_id := nullif(_dados->>'grupo_id', '')::uuid;
  v_categoria_id := nullif(_dados->>'categoria_id', '')::uuid;
  v_sub1_id := nullif(_dados->>'subcategoria1_id', '')::uuid;
  v_sub2_id := nullif(_dados->>'subcategoria2_id', '')::uuid;

  if _id is null then
    if v_grupo_id is null or v_categoria_id is null then
      raise exception 'Informe grupo e categoria do produto.' using errcode = 'P0001';
    end if;
    if v_nome is null then
      raise exception 'Informe o nome do produto.' using errcode = 'P0001';
    end if;
    v_modelo_id := null;
  else
    select modelo_id, nome, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id, valor_unitario, desconto_pct  -- [fechamento 11.9]
      into v_modelo_id, v_nome_atual, v_grupo_atual, v_categoria_atual, v_sub1_atual, v_sub2_atual, v_valor_unitario_atual, v_desconto_pct_atual
      from public.produtos_acabados
      where id = _id and tenant_id = v_tenant
      for update;  -- [pa-sync v1] trava a linha: o "antes" comparado abaixo e o UPDATE veem o MESMO estado
    if not found then
      raise exception 'Produto não encontrado';
    end if;

    v_e2_antes := public._grade_comprado_produto_foto('pa', _id);  -- [e2 grade]
    v_tem_oc := exists (select 1 from public.ocs_p_acabado_itens where produto_acabado_id = _id);  -- [r13] produto agora e item
    if v_tem_oc and (
      coalesce(v_nome, v_nome_atual) is distinct from v_nome_atual
      or v_grupo_id is distinct from v_grupo_atual
      or v_categoria_id is distinct from v_categoria_atual
      or v_sub1_id is distinct from v_sub1_atual
      or v_sub2_id is distinct from v_sub2_atual
    ) then
      raise exception 'Produto com pedido vinculado — desvincule a OC para alterar a identidade.'
        using errcode = 'P0001';
    end if;
  end if;

  v_qtd_total := coalesce(nullif(_dados->>'qtd_total', '')::int, 0);
  v_valor_unitario := coalesce(nullif(_dados->>'valor_unitario', '')::numeric, 0);
  v_desconto_pct := coalesce(nullif(_dados->>'desconto_pct', '')::numeric, 0);
  v_redistribuir := coalesce(_dados->>'redistribuir', 'false') = 'true';

  v_markup_atacado := nullif(_dados->>'markup_atacado', '')::numeric;
  v_markup_varejo := nullif(_dados->>'markup_varejo', '')::numeric;
  if (v_markup_atacado is not null and v_markup_atacado <= 0)
     or (v_markup_varejo is not null and v_markup_varejo <= 0) then
    raise exception 'O markup precisa ser maior que zero.' using errcode = 'P0001';
  end if;

  -- [tamanho-em v1] "Tamanho em" (P-85 A): só quando a chave vem no _dados (a tela manda só se mudou). Com card, o
  -- gatilho do produto (fn_produto_tamanho_tipo_handover) leva o valor ao modelo espelho e limpa o do produto.
  if _dados ? 'tamanho_tipo' then
    v_tt := nullif(_dados->>'tamanho_tipo', '');
    if v_tt is null or v_tt not in ('letra', 'numero') then
      raise exception 'tamanho_tipo invalido: use letra ou numero' using errcode = 'P0001';
    end if;
  end if;

  -- [i3 v1] Release I3: Categoria do tecido (grupo nao Acessorios) / Material do aviamento (Acessorios) do produto - so
  -- quando a chave vem no _dados (padrao tamanho_tipo; a tela manda sempre as 2); vazio = limpa. Fora da trava de
  -- identidade com OC e da trava da Integracao (campo informativo, P-219 A). Id de outra loja = recusa (o gatilho
  -- trg_pa_cat_material_tenant confere de novo).
  if _dados ? 'categoria_tecido_id' then
    v_cat_tecido := nullif(_dados->>'categoria_tecido_id', '')::uuid;
    if v_cat_tecido is not null and not exists (select 1 from public.categorias_tecido ct
                                                 where ct.id = v_cat_tecido and ct.tenant_id = v_tenant) then
      raise exception 'Categoria do tecido não encontrada nesta loja.' using errcode = 'P0001';
    end if;
  end if;
  if _dados ? 'material_aviamento_id' then
    v_mat_aviamento := nullif(_dados->>'material_aviamento_id', '')::uuid;
    if v_mat_aviamento is not null and not exists (select 1 from public.materiais_aviamento ma
                                                    where ma.id = v_mat_aviamento and ma.tenant_id = v_tenant) then
      raise exception 'Material do aviamento não encontrado nesta loja.' using errcode = 'P0001';
    end if;
  end if;

  -- [pa-linha v1] Paridade com o Plan. Tecido: a LINHA e do MODELO (nao do produto) — chave `linha_id` em _dados e REFLEXIVA (so
  -- grava modelos.linha_id do card espelho, mais abaixo; produto sem card ignora). So quando a chave vem (padrao tamanho_tipo);
  -- vazio = limpa. Linha de outra loja (ou inexistente) = recusa. `status` (so vale p/ produto SEM card; com card manda o kanban):
  -- pendente | reprovado; vazio = limpa; outro valor = recusa. Mensagens so ASCII.
  if _dados ? 'linha_id' then
    v_linha := nullif(_dados->>'linha_id', '')::uuid;
    if v_linha is not null and not exists (select 1 from public.linhas l
                                            where l.id = v_linha and l.tenant_id = v_tenant) then
      raise exception 'Linha de outra loja' using errcode = 'P0001';
    end if;
  end if;
  if _dados ? 'status' then
    v_status := nullif(_dados->>'status', '');
    if v_status is not null and v_status not in ('pendente', 'reprovado') then
      raise exception 'status invalido: use pendente ou reprovado' using errcode = 'P0001';
    end if;
  end if;

  select coalesce(jsonb_object_agg(v->>'ordem', coalesce(nullif(v->>'peso', '')::numeric, 0)), '{}'::jsonb)
    into v_pesos
    from jsonb_array_elements(coalesce(_variantes, '[]'::jsonb)) v;

  if v_redistribuir then
    v_split := public._split_maior_resto(v_qtd_total, v_pesos);
  end if;

  select
    coalesce(jsonb_agg(jsonb_build_object(  -- [dist-pa-pi v1]
      'ordem', (v->>'ordem')::int,
      'cor_id', nullif(v->>'cor_id', ''),
      'cor_apelido_id', nullif(v->>'cor_apelido_id', ''),
      'peso', coalesce(nullif(v->>'peso', '')::numeric, 0),
      'qtd', case when v_redistribuir
                  then coalesce((v_split->>(v->>'ordem'))::int, 0)
                  else coalesce(nullif(v->>'qtd', '')::int, 0)
             end
    ) || case when v ? 'distribuicao' then jsonb_build_object('distribuicao', v->'distribuicao') else '{}'::jsonb end), '[]'::jsonb),  -- [dist-pa-pi v1]
    coalesce(sum(case when v_redistribuir
                       then coalesce((v_split->>(v->>'ordem'))::int, 0)
                       else coalesce(nullif(v->>'qtd', '')::int, 0)
                  end), 0)
  into v_variantes_final, v_soma_var
  from jsonb_array_elements(coalesce(_variantes, '[]'::jsonb)) v;

  if not v_redistribuir and v_soma_var <> v_qtd_total then
    raise exception 'A soma das variantes (%) difere da quantidade total (%)', v_soma_var, v_qtd_total
      using errcode = 'P0001';
  end if;

  if v_modelo_id is not null then
    -- [leves L8, preco M1] custo_previsto da linha JA e preco x consumo x (1 + perda) (por peca) -> soma direta (antes
    -- multiplicava o consumo de novo); = _pa_recomputar_precos_modelo e _custo_unitario_modelos_core (CTE pa).
    select coalesce(sum(coalesce(me.custo_previsto, 0)), 0) into v_insumos
      from public.modelo_etiquetas me where me.modelo_id = v_modelo_id;
  end if;

  if _id is null then
    insert into public.produtos_acabados (
      tenant_id, nome, ref, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
      colecao_id, subcolecao, semana, empresa_id, representante_id, ref_fornecedor, composicao,
      grade_proporcao, qtd_total, valor_unitario, desconto_pct, insumos_total,
      markup_atacado, markup_varejo, foto_url, tamanho_tipo, categoria_tecido_id, material_aviamento_id,  -- [i3 v1]
      status,  -- [pa-linha v1]
      linha_id  -- [pa-linha-prod v1]
    ) values (
      v_tenant, v_nome, nullif(_dados->>'ref', ''), v_grupo_id, v_categoria_id,
      v_sub1_id, v_sub2_id,
      nullif(_dados->>'colecao_id', '')::uuid, _dados->>'subcolecao', _dados->>'semana',
      nullif(_dados->>'empresa_id', '')::uuid, nullif(_dados->>'representante_id', '')::uuid,
      _dados->>'ref_fornecedor', _dados->>'composicao',
      coalesce(_dados->'grade_proporcao', '{}'::jsonb), v_qtd_total, v_valor_unitario, v_desconto_pct, v_insumos,
      v_markup_atacado, v_markup_varejo, nullif(_dados->>'foto_url', ''), v_tt,  -- [tamanho-em v1]
      v_cat_tecido, v_mat_aviamento,  -- [i3 v1]
      v_status,  -- [pa-linha v1]
      v_linha  -- [pa-linha-prod v1] linha_id do produto (chave ausente = v_linha nulo = sem linha)
    ) returning id into v_id;
  else
    -- [fechamento 11.9] SIMETRIA com o importado: com o CUSTO do card FECHADO, mudar o custo de COMPRA do produto acabado
    -- (valor_unitario / desconto_pct) e barrado (42501 custo_fechado), IGUAL a _salvar_produto_importado_core (R2 condicional a
    -- v_muda_custo). So morde quando o valor DE FATO muda (round(,2) = a escala da coluna: o que o UPDATE grava vs o atual); nome/foto/
    -- markup/linha passam (o preco fechado segue guardado pelo recompute de resultado, 150000). Produto SEM card (v_modelo_id nulo) e a
    -- CRIACAO (ramo acima: card novo nasce aberto) nao passam por aqui. DEFINER, mas a barra usa auth.uid() (JWT da chamada).
    if v_modelo_id is not null
       and (round(v_valor_unitario, 2) is distinct from v_valor_unitario_atual
            or round(v_desconto_pct, 2) is distinct from v_desconto_pct_atual) then
      perform public._custo_fechado_barra(v_modelo_id, true);
    end if;

    update public.produtos_acabados set
      nome = coalesce(v_nome, nome),
      ref = coalesce(nullif(_dados->>'ref', ''), ref),
      grupo_id = v_grupo_id,
      categoria_id = v_categoria_id,
      subcategoria1_id = v_sub1_id,
      subcategoria2_id = v_sub2_id,
      colecao_id = nullif(_dados->>'colecao_id', '')::uuid,
      subcolecao = _dados->>'subcolecao',
      semana = _dados->>'semana',
      empresa_id = nullif(_dados->>'empresa_id', '')::uuid,
      representante_id = nullif(_dados->>'representante_id', '')::uuid,
      ref_fornecedor = _dados->>'ref_fornecedor',
      composicao = _dados->>'composicao',
      grade_proporcao = coalesce(_dados->'grade_proporcao', '{}'::jsonb),
      qtd_total = v_qtd_total,
      valor_unitario = v_valor_unitario,
      desconto_pct = v_desconto_pct,
      insumos_total = v_insumos,
      markup_atacado = v_markup_atacado,
      markup_varejo = v_markup_varejo,
      -- Última edição manda (set/2026): markup não-null LIMPA o preço fixo do canal, espelhando a RPC
      -- dedicada `_salvar_precos_fixo_produto_acabado_core`. Sem isto o save em LOTE deixava fixo E
      -- markup no mesmo canal (banco inconsistente + arredondamento ressuscitava no próximo ciclo).
      preco_atacado_fixo = case when v_markup_atacado is not null then null else preco_atacado_fixo end,
      preco_varejo_fixo = case when v_markup_varejo is not null then null else preco_varejo_fixo end,
      foto_url = nullif(_dados->>'foto_url', ''),
      tamanho_tipo = case when _dados ? 'tamanho_tipo' then v_tt else tamanho_tipo end,  -- [tamanho-em v1]
      categoria_tecido_id = case when _dados ? 'categoria_tecido_id' then v_cat_tecido else categoria_tecido_id end,  -- [i3 v1]
      material_aviamento_id = case when _dados ? 'material_aviamento_id' then v_mat_aviamento else material_aviamento_id end,  -- [i3 v1]
      status = case when _dados ? 'status' then v_status else status end,  -- [pa-linha v1]
      -- [pa-linha-prod v1] a Linha agora e tambem do PRODUTO (com ou sem card); chave ausente MANTEM (padrao `_dados ? 'chave'`).
      -- O UPDATE do card (abaixo) so roda DEPOIS deste: o gatilho de espelho modelo->produto ja encontra o valor igual e nao regrava.
      linha_id = case when _dados ? 'linha_id' then v_linha else linha_id end,
      updated_at = now()
    where id = _id and tenant_id = v_tenant
    returning nome, categoria_id, subcategoria1_id, subcategoria2_id
      into v_nome_final, v_categoria_final, v_sub1_final, v_sub2_final;
    v_id := _id;

    -- [pa-sync v1] P-136 A: o card só recebe do produto o que MUDOU neste save (valor novo IS DISTINCT FROM o gravado
    -- antes, lido acima), coluna a coluna; o resto fica como está no card (ex.: Categoria trocada no Planejamento).
    -- Nada mudou (ou o card já tem o valor, ex.: nome já levado por trg_espelho_modelo_nome_ref) = nenhum UPDATE:
    -- o rev do card não sobe e a trava da Integração (trg_zz_integracao_trava) não é acionada.
    if v_modelo_id is not null then
      update public.modelos set
        nome = case when v_nome_final is distinct from v_nome_atual then v_nome_final else nome end,
        categoria_principal_id = case when v_categoria_final is distinct from v_categoria_atual
                                      then v_categoria_final else categoria_principal_id end,
        subcategoria1_id = case when v_sub1_final is distinct from v_sub1_atual then v_sub1_final else subcategoria1_id end,
        subcategoria2_id = case when v_sub2_final is distinct from v_sub2_atual then v_sub2_final else subcategoria2_id end
      where id = v_modelo_id
        and ((v_nome_final is distinct from v_nome_atual and nome is distinct from v_nome_final)
          or (v_categoria_final is distinct from v_categoria_atual and categoria_principal_id is distinct from v_categoria_final)
          or (v_sub1_final is distinct from v_sub1_atual and subcategoria1_id is distinct from v_sub1_final)
          or (v_sub2_final is distinct from v_sub2_atual and subcategoria2_id is distinct from v_sub2_final));
    end if;

    -- [pa-linha v1] Linha REFLEXIVA: so quando a chave vem em _dados e o produto tem card; `IS DISTINCT FROM` = save sem mudanca
    -- de linha nao toca o card (o rev dele nao sobe, a trava da Integracao nao e acionada). A linha ja foi validada acima.
    if v_modelo_id is not null and _dados ? 'linha_id' then
      update public.modelos set linha_id = v_linha
       where id = v_modelo_id and tenant_id = v_tenant and linha_id is distinct from v_linha;
    end if;
  end if;

  -- [leves L8, sku #22] ordens das variantes ANTES deste save (a grade cor x tamanho do card espelho mora em
  -- modelo_grades com variante_numero = ordem).
  select coalesce(array_agg(pav.ordem), '{}'::int[]) into v_ordens_antes
    from public.produto_acabado_variantes pav where pav.produto_acabado_id = v_id;

  -- [dist-pa-pi v1] foto da distribuicao atual por ordem (payload sem a chave 'distribuicao' = MANTEM; estado completo com preservacao).
  select coalesce(jsonb_object_agg(pav.ordem::text, pav.distribuicao), '{}'::jsonb) into v_dist_antes
    from public.produto_acabado_variantes pav where pav.produto_acabado_id = v_id;
  delete from public.produto_acabado_variantes where produto_acabado_id = v_id;
  insert into public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao)  -- [dist-pa-pi v1]
  select v_tenant, v_id,
         (elem->>'ordem')::int,
         nullif(elem->>'cor_id', '')::uuid,
         nullif(elem->>'cor_apelido_id', '')::uuid,
         coalesce((elem->>'peso')::numeric, 0),
         coalesce((elem->>'qtd')::int, 0),
         coalesce(case when elem ? 'distribuicao' then elem->'distribuicao'
                       else v_dist_antes->(elem->>'ordem') end, '{}'::jsonb)  -- [dist-pa-pi v1] chave ausente = MANTEM
  from jsonb_array_elements(v_variantes_final) elem;

  -- [e2 grade] a grade do produto MUDOU neste Salvar (cores, quantidade total ou proporcao)? So entao: com pedido ou recebimento a grade nao muda por aqui (o resto do produto salva); sem eles, o card acompanha. Antes da limpeza da cor que saiu: o card e a Explosao veem a cor sair.
  if v_e2_antes is not null and public._grade_comprado_produto_foto('pa', v_id) is distinct from v_e2_antes then
    perform public._grade_comprado_exige_livre('pa', v_id);
    if v_modelo_id is not null then
      perform set_config('app.e2g_foto_antes', v_e2_antes::text, true);  -- para a Auditoria nomear a cor que saiu (a chamada abaixo consome e limpa)
      perform public._grade_comprado_produto_para_card('pa', v_id, 'Grade espelhada do produto');
    end if;
  end if;

  -- [leves L8, sku #22] a variante que SAIU neste save leva junto a grade dela no card espelho: sem isto, uma variante
  -- nova que reusasse a mesma ordem herdava a grade da apagada. So as ordens que existiam antes e nao vieram agora (a
  -- grade de quem fica nao muda). Produto travado pela Integracao ja recusa mudar variantes (trg_zz_integracao_trava_var).
  if v_modelo_id is not null and cardinality(v_ordens_antes) > 0 then
    delete from public.modelo_grades g
     where g.modelo_id = v_modelo_id
       and g.variante_numero = any (v_ordens_antes)
       and not exists (select 1 from jsonb_array_elements(v_variantes_final) e
                        where (e->>'ordem')::int = g.variante_numero);
  end if;

  perform public._pa_recomputar_precos_modelo(v_id);

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public._salvar_produto_importado_core(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid;
  v_id uuid;
  v_nome text;
  v_grupo_id uuid;
  v_categoria_id uuid;
  v_soma_merc numeric;
  v_soma_frete numeric;
  rec jsonb;
  v_ord int;
  v_tt text;  -- [tamanho-em v1]
  v_modelo_id uuid;                     -- [leves L8, sku #22]
  v_ordens_antes int[] := '{}'::int[];  -- [leves L8, sku #22]
  v_vu_m1 numeric := 0;                 -- [leves L8, P-207 A]
  v_cat_tecido uuid;                    -- [i3 v1]
  v_mat_aviamento uuid;                 -- [i3 v1]
  v_linha uuid;                         -- [pa-linha v1]
  v_status text;                        -- [pa-linha v1]
  v_dist_antes jsonb;                   -- [dist-pa-pi v1] {ordem::text: distribuicao} de ANTES (preserva chave ausente)
  v_e2_antes jsonb;                     -- [e2 grade] retrato da grade gravada do produto ANTES deste Salvar
  v_e2_soma int;                        -- [e2 grade]
  v_e2_total int;                       -- [e2 grade]
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  v_tenant := public.get_user_tenant_id();
  if v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inativa ou sem tenant — operação não permitida' using errcode = '42501';
  end if;

  v_nome := nullif(_dados->>'nome','');
  v_grupo_id := nullif(_dados->>'grupo_id','')::uuid;
  v_categoria_id := nullif(_dados->>'categoria_id','')::uuid;

  -- Validação Σ% por base = 100 (só quando há etapas da base).
  select coalesce(sum((e->>'percentual')::numeric),0) into v_soma_merc
    from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e where e->>'base' = 'mercadoria';
  select coalesce(sum((e->>'percentual')::numeric),0) into v_soma_frete
    from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e where e->>'base' = 'frete';
  if exists(select 1 from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e where e->>'base'='mercadoria') and round(v_soma_merc,2) <> 100 then
    raise exception 'A soma das etapas de mercadoria (%) precisa fechar 100%%.', round(v_soma_merc,2) using errcode = 'P0001';
  end if;
  if exists(select 1 from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e where e->>'base'='frete') and round(v_soma_frete,2) <> 100 then
    raise exception 'A soma das etapas de frete (%) precisa fechar 100%%.', round(v_soma_frete,2) using errcode = 'P0001';
  end if;

  -- [tamanho-em v1] "Tamanho em" (P-85 A): só quando a chave vem no _dados (a tela manda só se mudou). Com card, o
  -- gatilho do produto (fn_produto_tamanho_tipo_handover) leva o valor ao modelo espelho e limpa o do produto.
  if _dados ? 'tamanho_tipo' then
    v_tt := nullif(_dados->>'tamanho_tipo', '');
    if v_tt is null or v_tt not in ('letra', 'numero') then
      raise exception 'tamanho_tipo invalido: use letra ou numero' using errcode = 'P0001';
    end if;
  end if;

  -- [i3 v1] Release I3: Categoria do tecido (grupo nao Acessorios) / Material do aviamento (Acessorios) do produto - so
  -- quando a chave vem no _dados (padrao tamanho_tipo; a tela manda sempre as 2); vazio = limpa. Fora da trava de
  -- identidade com OC e da trava da Integracao (campo informativo, P-219 A). Id de outra loja = recusa (o gatilho
  -- trg_pi_cat_material_tenant confere de novo).
  if _dados ? 'categoria_tecido_id' then
    v_cat_tecido := nullif(_dados->>'categoria_tecido_id', '')::uuid;
    if v_cat_tecido is not null and not exists (select 1 from public.categorias_tecido ct
                                                 where ct.id = v_cat_tecido and ct.tenant_id = v_tenant) then
      raise exception 'Categoria do tecido não encontrada nesta loja.' using errcode = 'P0001';
    end if;
  end if;
  if _dados ? 'material_aviamento_id' then
    v_mat_aviamento := nullif(_dados->>'material_aviamento_id', '')::uuid;
    if v_mat_aviamento is not null and not exists (select 1 from public.materiais_aviamento ma
                                                    where ma.id = v_mat_aviamento and ma.tenant_id = v_tenant) then
      raise exception 'Material do aviamento não encontrado nesta loja.' using errcode = 'P0001';
    end if;
  end if;

  -- [pa-linha v1] Paridade com o Plan. Tecido: a LINHA e do MODELO (nao do produto) — chave `linha_id` em _dados e REFLEXIVA (so
  -- grava modelos.linha_id do card espelho, mais abaixo; produto sem card ignora). So quando a chave vem (padrao tamanho_tipo);
  -- vazio = limpa. Linha de outra loja (ou inexistente) = recusa. `status` (so vale p/ produto SEM card; com card manda o kanban):
  -- pendente | reprovado; vazio = limpa; outro valor = recusa. Mensagens so ASCII.
  if _dados ? 'linha_id' then
    v_linha := nullif(_dados->>'linha_id', '')::uuid;
    if v_linha is not null and not exists (select 1 from public.linhas l
                                            where l.id = v_linha and l.tenant_id = v_tenant) then
      raise exception 'Linha de outra loja' using errcode = 'P0001';
    end if;
  end if;
  if _dados ? 'status' then
    v_status := nullif(_dados->>'status', '');
    if v_status is not null and v_status not in ('pendente', 'reprovado') then
      raise exception 'status invalido: use pendente ou reprovado' using errcode = 'P0001';
    end if;
  end if;

  -- [e2 grade] a soma das quantidades das cores precisa fechar a quantidade total (como no Produto Acabado), antes de gravar qualquer coisa; o retrato de antes serve para saber se a grade mudou
  if _id is not null then
    v_e2_antes := public._grade_comprado_produto_foto('pi', _id);
  end if;
  select coalesce(sum(coalesce(nullif(e->>'qtd','')::int, 0)), 0) into v_e2_soma
    from jsonb_array_elements(case when jsonb_typeof(_variantes) = 'array' then _variantes else '[]'::jsonb end) e;
  v_e2_total := coalesce((_dados->>'qtd_total')::int, (select x.qtd_total from public.produtos_importados x where x.id = _id and x.tenant_id = v_tenant), 0);
  if v_e2_soma <> v_e2_total then
    raise exception 'A soma das variantes (%) difere da quantidade total (%)', v_e2_soma, v_e2_total using errcode = 'P0001';
  end if;

  -- [fechamento Task 8 / Task 9] preco do canal FECHADO trava a escrita de usuario ANTES de gravar (o UPDATE principal abaixo ja
  -- escreve markup/fixo). So para produto EXISTENTE com card (_id + modelo_id); novo produto nao tem fechamento. "Canal tocado" = o
  -- resultado (fixo+markup) que o Salvar vai gravar naquele canal difere do atual (mesma regra J2 do UPDATE de preco; cobre mudar
  -- fixo, mudar markup, zerar->NULL e limpar o fixo ao gravar markup). Recompute de sistema (receber OC) chama _imp_recomputar DIRETO
  -- (liga a GUC) e nao passa por aqui. v_modelo = produtos_importados.modelo_id.
  --
  -- [fechamento Task 8 FIX-ROUND 3] 2 reforcos NOVOS, SO para produto EXISTENTE com card (_id + modelo_id), ANTES de qualquer
  -- mutacao:
  --  (R1) estende o gate de PRECO fechado para cobrir mudanca de CUSTO de compra (valor_unitario_m1, cotacao_ref, cotacao_final,
  --       peso_kg, transporte_m2, desconto_pct e as etapas) — o custo recalcula o preco fechado por baixo via _imp_recomputar_precos_modelo
  --       (L681). Se QUALQUER custo muda vs o atual, mexe no preco derivado dos DOIS canais -> _preco_comprado_fechado_barra(v_mdl,true,true).
  --       "Muda" = a chave de custo veio em _dados E o valor que o UPDATE principal vai gravar (mesmo coalesce de L561-566) e DISTINCT
  --       FROM o atual; OU as etapas (_etapas) diferem do conjunto atual (ordem/base/percentual/cotacao). Mantem o gate markup/fixo (J2).
  --       [FIX-ROUND 4] fecha 2 buracos de gate-vs-acao achados pela revisao de seguranca: (a) #1 HIGH parser-differential — o DELETE
  --       usa coalesce(_etapas,'[]'), entao _etapas NULL/nao-array APAGA as etapas (custo) e o gate tem de comparar normalizando de
  --       coalesce(_etapas,'[]') SEMPRE (nao so quando array); idem _variantes (peso/qtd entram no custo); (b) #2 MEDIUM — soma ao
  --       v_muda_custo as demais entradas de custo que o UPDATE principal grava: moeda_compra, moeda_intermediaria, qtd_total, grade_proporcao.
  --  (R2) barra a edicao quando o CUSTO do modelo espelho esta fechado (a grade/insumo e o custo de compra entram na composicao do
  --       custo) — _custo_fechado_barra(v_mdl,true), MESMA regra do interno e da revenda (espelha L300 do _salvar_grade_revenda_core).
  --       permite_sistema=true: o aplicador de custo (GUC app.custo_sistema='on') passa; so a escrita de USUARIO barra.
  if _id is not null then
    declare
      v_mdl uuid;
      v_af numeric; v_am numeric; v_vf numeric; v_vm numeric;
      v_af0 numeric; v_am0 numeric; v_vf0 numeric; v_vm0 numeric;
      -- [FIX-ROUND 3] CUSTO de compra: valor que o UPDATE principal vai gravar (coalesce da chave vs atual) e o atual, p/ detectar mudanca.
      v_vu_novo numeric; v_cr_novo numeric; v_cf_novo numeric; v_pk_novo numeric; v_tm_novo numeric; v_dp_novo numeric;
      v_vu_at numeric; v_cr_at numeric; v_cf_at numeric; v_pk_at numeric; v_tm_at numeric; v_dp_at numeric;
      v_muda_custo boolean := false;
      v_etapas_atuais jsonb;
      v_etapas_novas jsonb;
      -- [FIX-ROUND 4] outras entradas de custo que o UPDATE principal grava e que entram no preco derivado (achado #2 da revisao):
      -- moeda_compra/intermediaria, qtd_total, grade_proporcao — "gravado vs atual" (mesmo coalesce/CASE do UPDATE principal).
      v_mc_novo text; v_mc_at text; v_mi_novo text; v_mi_at text;
      v_qt_novo int; v_qt_at int; v_gp_novo jsonb; v_gp_at jsonb;
      v_var_atuais jsonb; v_var_novas jsonb;
    begin
      select x.modelo_id,
        case when _dados ? 'preco_atacado_fixo' then nullif(_dados->>'preco_atacado_fixo','')::numeric
             when nullif(_dados->>'markup_atacado','') is not null then null
             else x.preco_atacado_fixo end,
        case when _dados ? 'preco_atacado_fixo' and nullif(_dados->>'preco_atacado_fixo','') is not null then null
             when _dados ? 'preco_atacado_fixo' then coalesce(nullif(_dados->>'markup_atacado','')::numeric, x.markup_atacado)
             when nullif(_dados->>'markup_atacado','') is not null then nullif(_dados->>'markup_atacado','')::numeric
             else x.markup_atacado end,
        case when _dados ? 'preco_varejo_fixo' then nullif(_dados->>'preco_varejo_fixo','')::numeric
             when nullif(_dados->>'markup_varejo','') is not null then null
             else x.preco_varejo_fixo end,
        case when _dados ? 'preco_varejo_fixo' and nullif(_dados->>'preco_varejo_fixo','') is not null then null
             when _dados ? 'preco_varejo_fixo' then coalesce(nullif(_dados->>'markup_varejo','')::numeric, x.markup_varejo)
             when nullif(_dados->>'markup_varejo','') is not null then nullif(_dados->>'markup_varejo','')::numeric
             else x.markup_varejo end,
        x.preco_atacado_fixo, x.markup_atacado, x.preco_varejo_fixo, x.markup_varejo,
        -- [FIX-ROUND 3] CUSTO: o MESMO coalesce((_dados->>'x')::numeric, x) do UPDATE principal (L561-566), e o valor atual.
        coalesce((_dados->>'valor_unitario_m1')::numeric, x.valor_unitario_m1),
        coalesce((_dados->>'cotacao_ref')::numeric,       x.cotacao_ref),
        coalesce((_dados->>'cotacao_final')::numeric,     x.cotacao_final),
        coalesce((_dados->>'peso_kg')::numeric,           x.peso_kg),
        coalesce((_dados->>'transporte_m2')::numeric,     x.transporte_m2),
        coalesce((_dados->>'desconto_pct')::numeric,      x.desconto_pct),
        x.valor_unitario_m1, x.cotacao_ref, x.cotacao_final, x.peso_kg, x.transporte_m2, x.desconto_pct,
        -- [FIX-ROUND 4] moeda/qtd/grade: o MESMO coalesce/CASE do UPDATE principal (moeda_compra com coalesce+nullif; moeda_intermediaria
        -- grava incondicional = nullif; qtd_total coalesce; grade_proporcao coalesce), e o valor atual.
        coalesce(nullif(_dados->>'moeda_compra',''), x.moeda_compra),  nullif(_dados->>'moeda_intermediaria',''),
        coalesce((_dados->>'qtd_total')::int, x.qtd_total),            coalesce(_dados->'grade_proporcao', x.grade_proporcao),
        x.moeda_compra, x.moeda_intermediaria, x.qtd_total, x.grade_proporcao
      into v_mdl, v_af, v_am, v_vf, v_vm, v_af0, v_am0, v_vf0, v_vm0,
           v_vu_novo, v_cr_novo, v_cf_novo, v_pk_novo, v_tm_novo, v_dp_novo,
           v_vu_at, v_cr_at, v_cf_at, v_pk_at, v_tm_at, v_dp_at,
           v_mc_novo, v_mi_novo, v_qt_novo, v_gp_novo,
           v_mc_at, v_mi_at, v_qt_at, v_gp_at
      from public.produtos_importados x where x.id = _id and x.tenant_id = v_tenant;
      if v_mdl is not null then
        -- [FIX-ROUND 3 / R1] mudou ALGUM custo de compra? (chave veio E valor gravado difere do atual). As chaves que o UPDATE
        -- principal grava por coalesce so trocam o valor quando vieram NAO-nulas; comparar "gravado vs atual" cobre exatamente isso.
        v_muda_custo := (v_vu_novo is distinct from v_vu_at)
                     or (v_cr_novo is distinct from v_cr_at)
                     or (v_cf_novo is distinct from v_cf_at)
                     or (v_pk_novo is distinct from v_pk_at)
                     or (v_tm_novo is distinct from v_tm_at)
                     or (v_dp_novo is distinct from v_dp_at)
                     -- [FIX-ROUND 4 / achado #2] moeda/qtd/grade: "gravado vs atual" (espelho do UPDATE principal).
                     or (v_mc_novo is distinct from v_mc_at)
                     or (v_mi_novo is distinct from v_mi_at)
                     or (v_qt_novo is distinct from v_qt_at)
                     or (v_gp_novo is distinct from v_gp_at);
        -- etapas de importacao tambem sao CUSTO (percentuais/cotacoes). O DELETE+reinsert abaixo usa coalesce(_etapas,'[]') —
        -- entao _etapas NULL/nao-array APAGA as etapas (achado #1 HIGH, parser-differential). Normalizo SEMPRE de coalesce(_etapas,'[]')
        -- (igual ao DELETE) e comparo com o atual: se difere, mudou o custo. jsonb_typeof(nao-array) -> nao itera -> conjunto vazio,
        -- e apagar etapas existentes conta como mudanca.
        if not v_muda_custo then
          select coalesce(jsonb_agg(jsonb_build_object(
                   'ordem', coalesce(e.ordem,0),
                   'base', coalesce(nullif(e.base,''),'mercadoria'),
                   'percentual', coalesce(e.percentual,0),
                   'cotacao', coalesce(e.cotacao,0)) order by coalesce(e.ordem,0), e.base), '[]'::jsonb)
            into v_etapas_atuais
            from public.produto_importado_etapas e where e.produto_importado_id = _id;
          select coalesce(jsonb_agg(jsonb_build_object(
                   'ordem', coalesce((e->>'ordem')::int,0),
                   'base', coalesce(nullif(e->>'base',''),'mercadoria'),
                   'percentual', coalesce((e->>'percentual')::numeric,0),
                   'cotacao', coalesce((e->>'cotacao')::numeric,0)) order by coalesce((e->>'ordem')::int,0), coalesce(nullif(e->>'base',''),'mercadoria')), '[]'::jsonb)
            into v_etapas_novas
            from jsonb_array_elements(case when jsonb_typeof(_etapas) = 'array' then _etapas else '[]'::jsonb end) e;
          if v_etapas_novas is distinct from v_etapas_atuais then
            v_muda_custo := true;
          end if;
        end if;
        -- [FIX-ROUND 4 / achado #2] VARIANTES (peso/qtd entram no custo). Mesmo tratamento das etapas: normalizo de coalesce(_variantes,'[]')
        -- (igual ao DELETE+reinsert de produto_importado_variantes) por ordem->(peso,qtd) e comparo com o atual; _variantes NULL/nao-array
        -- que apague variantes existentes conta como mudanca.
        if not v_muda_custo then
          select coalesce(jsonb_agg(jsonb_build_object(
                   'ordem', coalesce(piv.ordem,0),
                   'peso', coalesce(piv.peso,0),
                   'qtd', coalesce(piv.qtd,0)) order by coalesce(piv.ordem,0)), '[]'::jsonb)
            into v_var_atuais
            from public.produto_importado_variantes piv where piv.produto_importado_id = _id;
          select coalesce(jsonb_agg(jsonb_build_object(
                   'ordem', coalesce((e->>'ordem')::int,0),
                   'peso', coalesce((e->>'peso')::numeric,0),
                   'qtd', coalesce((e->>'qtd')::int,0)) order by coalesce((e->>'ordem')::int,0)), '[]'::jsonb)
            into v_var_novas
            from jsonb_array_elements(case when jsonb_typeof(_variantes) = 'array' then _variantes else '[]'::jsonb end) e;
          if v_var_novas is distinct from v_var_atuais then
            v_muda_custo := true;
          end if;
        end if;

        -- [fechamento 11.4 / I3] R2 CONDICIONAL: o _custo_fechado_barra(v_mdl,true) deixou de ser incondicional no topo (que travava o
        -- Salvar INTEIRO do importado com custo fechado e tornava o gate granular codigo morto). Agora so barra se algo MUDA o custo
        -- (v_muda_custo ja cobre compra, etapas, variantes e moedas); nome/foto/categoria/linha passam. Grade/insumo ficam com o gatilho
        -- de composicao (11.3). A barra de custo vem ANTES da de preco (precedencia: custo+preco fechados e mudar custo -> custo_fechado).
        if v_muda_custo then
          perform public._custo_fechado_barra(v_mdl, true);
        end if;

        -- gate de PRECO fechado: mudar o custo mexe no preco derivado dos DOIS canais; mais a regra J2 markup/fixo de sempre.
        perform public._preco_comprado_fechado_barra(
          v_mdl,
          v_muda_custo or ((v_vf, v_vm) is distinct from (v_vf0, v_vm0)),
          v_muda_custo or ((v_af, v_am) is distinct from (v_af0, v_am0)));
      end if;
    end;
  end if;

  if _id is null then
    if v_grupo_id is null or v_categoria_id is null then
      raise exception 'Informe grupo e categoria do produto.' using errcode = 'P0001';
    end if;
    if v_nome is null then
      raise exception 'Informe o nome do produto.' using errcode = 'P0001';
    end if;
    insert into public.produtos_importados (
      tenant_id, nome, ref, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
      colecao_id, subcolecao, semana, empresa_id, representante_id, ref_fornecedor,
      composicao, grade_proporcao, qtd_total, foto_url, data_pedido, data_prevista, data_entrega,
      moeda_compra, moeda_intermediaria, valor_unitario_m1, cotacao_ref, peso_kg, transporte_m2,
      desconto_pct, cotacao_final, markup_atacado, markup_varejo, tamanho_tipo, categoria_tecido_id, material_aviamento_id,  -- [i3 v1]
      status,  -- [pa-linha v1]
      linha_id  -- [pa-linha-prod v1]
    ) values (
      -- ref: se o usuário digitou uma REF manual, ela é gravada e o trigger fn_produto_importado_ref
      -- NÃO a sobrescreve (ele só gera quando new.ref é vazio). Senão null → trigger gera a automática.
      v_tenant, v_nome, nullif(_dados->>'ref',''), v_grupo_id, v_categoria_id,
      nullif(_dados->>'subcategoria1_id','')::uuid, nullif(_dados->>'subcategoria2_id','')::uuid,
      nullif(_dados->>'colecao_id','')::uuid, nullif(_dados->>'subcolecao',''), nullif(_dados->>'semana',''),
      nullif(_dados->>'empresa_id','')::uuid, nullif(_dados->>'representante_id','')::uuid, nullif(_dados->>'ref_fornecedor',''),
      nullif(_dados->>'composicao',''), coalesce(_dados->'grade_proporcao','{}'::jsonb), coalesce((_dados->>'qtd_total')::int,0),
      nullif(_dados->>'foto_url',''), nullif(_dados->>'data_pedido','')::date, nullif(_dados->>'data_prevista','')::date, nullif(_dados->>'data_entrega','')::date,
      coalesce(nullif(_dados->>'moeda_compra',''),'RMB'), nullif(_dados->>'moeda_intermediaria',''),
      coalesce((_dados->>'valor_unitario_m1')::numeric,0), coalesce((_dados->>'cotacao_ref')::numeric,0),
      coalesce((_dados->>'peso_kg')::numeric,0), coalesce((_dados->>'transporte_m2')::numeric,0),
      coalesce((_dados->>'desconto_pct')::numeric,0), coalesce((_dados->>'cotacao_final')::numeric,0),
      nullif(_dados->>'markup_atacado','')::numeric, nullif(_dados->>'markup_varejo','')::numeric,
      v_tt,  -- [tamanho-em v1]
      v_cat_tecido, v_mat_aviamento,  -- [i3 v1]
      v_status,  -- [pa-linha v1]
      v_linha  -- [pa-linha-prod v1] linha_id do produto (chave ausente = v_linha nulo = sem linha)
    ) returning id into v_id;
  else
    update public.produtos_importados set
      nome = coalesce(v_nome, nome),
      -- ref: grava a manual digitada; se vier vazia, mantém a atual (não zera a REF existente).
      ref = coalesce(nullif(_dados->>'ref',''), ref),
      grupo_id = coalesce(v_grupo_id, grupo_id),
      categoria_id = coalesce(v_categoria_id, categoria_id),
      subcategoria1_id = nullif(_dados->>'subcategoria1_id','')::uuid,
      subcategoria2_id = nullif(_dados->>'subcategoria2_id','')::uuid,
      subcolecao = nullif(_dados->>'subcolecao',''),
      semana = nullif(_dados->>'semana',''),
      empresa_id = nullif(_dados->>'empresa_id','')::uuid,
      representante_id = nullif(_dados->>'representante_id','')::uuid,
      ref_fornecedor = nullif(_dados->>'ref_fornecedor',''),
      composicao = nullif(_dados->>'composicao',''),
      grade_proporcao = coalesce(_dados->'grade_proporcao', grade_proporcao),
      qtd_total = coalesce((_dados->>'qtd_total')::int, qtd_total),
      foto_url = nullif(_dados->>'foto_url',''),
      data_pedido = nullif(_dados->>'data_pedido','')::date,
      data_prevista = nullif(_dados->>'data_prevista','')::date,
      data_entrega = nullif(_dados->>'data_entrega','')::date,
      moeda_compra = coalesce(nullif(_dados->>'moeda_compra',''), moeda_compra),
      moeda_intermediaria = nullif(_dados->>'moeda_intermediaria',''),
      valor_unitario_m1 = coalesce((_dados->>'valor_unitario_m1')::numeric, valor_unitario_m1),
      cotacao_ref = coalesce((_dados->>'cotacao_ref')::numeric, cotacao_ref),
      peso_kg = coalesce((_dados->>'peso_kg')::numeric, peso_kg),
      transporte_m2 = coalesce((_dados->>'transporte_m2')::numeric, transporte_m2),
      desconto_pct = coalesce((_dados->>'desconto_pct')::numeric, desconto_pct),
      cotacao_final = coalesce((_dados->>'cotacao_final')::numeric, cotacao_final),
      markup_atacado = nullif(_dados->>'markup_atacado','')::numeric,
      markup_varejo = nullif(_dados->>'markup_varejo','')::numeric,
      tamanho_tipo = case when _dados ? 'tamanho_tipo' then v_tt else tamanho_tipo end,  -- [tamanho-em v1]
      categoria_tecido_id = case when _dados ? 'categoria_tecido_id' then v_cat_tecido else categoria_tecido_id end,  -- [i3 v1]
      material_aviamento_id = case when _dados ? 'material_aviamento_id' then v_mat_aviamento else material_aviamento_id end,  -- [i3 v1]
      status = case when _dados ? 'status' then v_status else status end,  -- [pa-linha v1]
      -- [pa-linha-prod v1] a Linha agora e tambem do PRODUTO (com ou sem card); chave ausente MANTEM (padrao `_dados ? 'chave'`).
      -- O UPDATE do card (abaixo) so roda DEPOIS deste: o gatilho de espelho modelo->produto ja encontra o valor igual e nao regrava.
      linha_id = case when _dados ? 'linha_id' then v_linha else linha_id end,
      updated_at = now()
    where id = _id and tenant_id = v_tenant
    returning id into v_id;
    if v_id is null then raise exception 'Produto não encontrado'; end if;
  end if;

  -- [leves L8, P-207 A + Q2] etapa de MERCADORIA (base vazia = mercadoria) com % > 0 e cotacao <= 0 nao converte (o landed
  -- a ignora e a parcela da OC sai 0 e e pulada): recusa - mas SO quando a compra tem valor (valor_unitario_m1 > 0, o valor
  -- JA gravado nesta transacao). Produto recem-criado/sem valor salva os outros campos sem a cotacao de referencia. Mesma
  -- regra na tela (erroCotacaoEtapas, src/lib/importado-etapas.ts) e na OC (_salvar_oc_importado_core). Frete com cotacao
  -- 0 segue valendo (= identidade, "deixe 1 se o frete ja esta em R$").
  select pi.modelo_id, coalesce(pi.valor_unitario_m1, 0) into v_modelo_id, v_vu_m1
    from public.produtos_importados pi where pi.id = v_id and pi.tenant_id = v_tenant;
  if v_vu_m1 > 0 and exists(select 1 from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e
             where coalesce(nullif(e->>'base',''),'mercadoria') = 'mercadoria'
               and coalesce(nullif(e->>'percentual','')::numeric, 0) > 0
               and coalesce(nullif(e->>'cotacao','')::numeric, 0) <= 0) then
    raise exception 'Informe a cotacao da etapa de mercadoria (percentual maior que zero e cotacao zerada).' using errcode = 'P0001';
  end if;

  -- [pa-linha v1] Linha REFLEXIVA: so quando a chave vem em _dados e o produto tem card (v_modelo_id, lido acima); `IS DISTINCT FROM` =
  -- save sem mudanca de linha nao toca o card (o rev dele nao sobe, a trava da Integracao nao e acionada). A linha ja foi validada acima.
  if v_modelo_id is not null and _dados ? 'linha_id' then
    update public.modelos set linha_id = v_linha
     where id = v_modelo_id and tenant_id = v_tenant and linha_id is distinct from v_linha;
  end if;

  -- [integracao v1] D14/R1: o preço do Importado grava no SALVAR da tela, NESTA transação (a do _rev_base do wrapper).
  -- Preço FIXO no _dados = preço exato do canal e ZERA o markup dele; sem fixo, markup não-nulo LIMPA o fixo ("última
  -- edição manda", como a revenda — fix 2efa2ba); sem nenhum dos dois, o fixo fica (outros gravadores não mandam as chaves).
  -- ruling do controlador, G-migration fix 3 #J2 (P-91 A): a chave preco_atacado_fixo/preco_varejo_fixo PRESENTE com
  -- vazio/NULL (com o markup do canal TAMBÉM vazio/ausente) agora LIMPA o fixo — espelha exatamente o comportamento
  -- do Produto Acabado (o front chama salvar_precos_fixo_produto_acabado com _tocar_varejo=true incondicionalmente a
  -- cada blur que muda o valor exibido, inclusive apagar para vazio: novo=null !== atual dispara _tocar_varejo=true,
  -- _preco_varejo_fixo=null, que grava preco_varejo_fixo=NULL sem olhar o markup — ver ProdutoCard.tsx/
  -- useRevendaPlanejamento.ts). Antes, a chave presente-e-vazia caía no MESMO ramo de "chave ausente" (mantinha o
  -- valor atual, "else x.preco_varejo_fixo") quando o markup também estava vazio — "apagar o Valor" no Importado
  -- não apagava o fixo (D14 do parecer, nuance aceita como bug pelo dono na P-91). Regra final (3 casos, na MESMA
  -- ORDEM de prioridade do código original — fixo primeiro): (1) chave do fixo PRESENTE com número → grava o fixo
  -- exato e zera o markup do canal (prioridade sobre um markup que porventura venha junto no mesmo payload — R1,
  -- "o SALVAR grava o fixo exato e zera o markup"); (2) senão, chave do fixo PRESENTE mas vazia/NULL → NOVO (J2):
  -- limpa o fixo (NULL); o markup do canal só é setado se a chave dele TAMBÉM vier presente com número, senão fica
  -- como estava; (3) chave do fixo AUSENTE e markup do canal PRESENTE e não-vazio → limpa o fixo (NULL) e grava o
  -- markup — "última edição manda" original, preservado byte a byte (era o ÚNICO jeito de limpar o fixo antes do
  -- J2); (4) nenhuma das duas chaves presentes/preenchidas → nada muda (outros gravadores não mandam as chaves).
  if coalesce(nullif(_dados->>'preco_atacado_fixo','')::numeric, 1) <= 0
     or coalesce(nullif(_dados->>'preco_varejo_fixo','')::numeric, 1) <= 0 then
    raise exception 'O preço precisa ser maior que zero.' using errcode = 'P0001';
  end if;
  update public.produtos_importados p
     set preco_atacado_fixo = n.af, markup_atacado = n.am, preco_varejo_fixo = n.vf, markup_varejo = n.vm
    from (select
            case when _dados ? 'preco_atacado_fixo' then nullif(_dados->>'preco_atacado_fixo','')::numeric
                 when nullif(_dados->>'markup_atacado','') is not null then null
                 else x.preco_atacado_fixo end as af,
            case when _dados ? 'preco_atacado_fixo' and nullif(_dados->>'preco_atacado_fixo','') is not null then null
                 when _dados ? 'preco_atacado_fixo' then coalesce(nullif(_dados->>'markup_atacado','')::numeric, x.markup_atacado)
                 when nullif(_dados->>'markup_atacado','') is not null then nullif(_dados->>'markup_atacado','')::numeric
                 else x.markup_atacado end as am,
            case when _dados ? 'preco_varejo_fixo' then nullif(_dados->>'preco_varejo_fixo','')::numeric
                 when nullif(_dados->>'markup_varejo','') is not null then null
                 else x.preco_varejo_fixo end as vf,
            case when _dados ? 'preco_varejo_fixo' and nullif(_dados->>'preco_varejo_fixo','') is not null then null
                 when _dados ? 'preco_varejo_fixo' then coalesce(nullif(_dados->>'markup_varejo','')::numeric, x.markup_varejo)
                 when nullif(_dados->>'markup_varejo','') is not null then nullif(_dados->>'markup_varejo','')::numeric
                 else x.markup_varejo end as vm
            from public.produtos_importados x where x.id = v_id) n
   where p.id = v_id
     and (p.preco_atacado_fixo, p.markup_atacado, p.preco_varejo_fixo, p.markup_varejo) is distinct from (n.af, n.am, n.vf, n.vm);

  -- [leves L8, sku #22] ordens das variantes ANTES deste save (a grade cor x tamanho do card espelho mora em
  -- modelo_grades com variante_numero = ordem).
  select coalesce(array_agg(piv.ordem), '{}'::int[]) into v_ordens_antes
    from public.produto_importado_variantes piv where piv.produto_importado_id = v_id;

  -- Variantes: estado completo (apaga e reinsere pela ordem recebida).
  -- [dist-pa-pi v1] foto da distribuicao atual por ordem (payload sem a chave 'distribuicao' = MANTEM; estado completo com preservacao).
  select coalesce(jsonb_object_agg(piv.ordem::text, piv.distribuicao), '{}'::jsonb) into v_dist_antes
    from public.produto_importado_variantes piv where piv.produto_importado_id = v_id;
  delete from public.produto_importado_variantes where produto_importado_id = v_id;
  for rec in select * from jsonb_array_elements(coalesce(_variantes,'[]'::jsonb)) loop
    insert into public.produto_importado_variantes (tenant_id, produto_importado_id, ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao)  -- [dist-pa-pi v1]
    values (v_tenant, v_id, coalesce((rec->>'ordem')::int, 0),
      nullif(rec->>'cor_id','')::uuid, nullif(rec->>'cor_apelido_id','')::uuid,
      coalesce((rec->>'peso')::numeric,0), coalesce((rec->>'qtd')::int,0),
      coalesce(case when rec ? 'distribuicao' then rec->'distribuicao'
                    else v_dist_antes->((coalesce((rec->>'ordem')::int, 0))::text) end, '{}'::jsonb));  -- [dist-pa-pi v1] chave ausente = MANTEM
  end loop;

  -- [e2 grade] a grade do produto MUDOU neste Salvar (cores, quantidade total ou proporcao)? So entao: com pedido ou recebimento a grade nao muda por aqui (o resto do produto salva); sem eles, o card acompanha. Antes da limpeza da cor que saiu: o card e a Explosao veem a cor sair.
  if v_e2_antes is not null and public._grade_comprado_produto_foto('pi', v_id) is distinct from v_e2_antes then
    perform public._grade_comprado_exige_livre('pi', v_id);
    if v_modelo_id is not null then
      perform set_config('app.e2g_foto_antes', v_e2_antes::text, true);  -- para a Auditoria nomear a cor que saiu (a chamada abaixo consome e limpa)
      perform public._grade_comprado_produto_para_card('pi', v_id, 'Grade espelhada do produto');
    end if;
  end if;

  -- [leves L8, sku #22] a variante que SAIU neste save leva junto a grade dela no card espelho (mesma regra da revenda,
  -- _salvar_produto_acabado_core): so as ordens que existiam antes e nao vieram agora; card da MESMA loja. Produto travado
  -- pela Integracao ja recusa mudar variantes (trg_zz_integracao_trava_var).
  if v_modelo_id is not null and cardinality(v_ordens_antes) > 0
     and exists (select 1 from public.modelos m where m.id = v_modelo_id and m.tenant_id = v_tenant) then
    delete from public.modelo_grades g
     where g.modelo_id = v_modelo_id
       and g.variante_numero = any (v_ordens_antes)
       and not exists (select 1 from jsonb_array_elements(coalesce(_variantes,'[]'::jsonb)) e
                        where coalesce((e->>'ordem')::int, 0) = g.variante_numero);
  end if;

  -- Etapas: estado completo.
  delete from public.produto_importado_etapas where produto_importado_id = v_id;
  for rec in select * from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) loop
    insert into public.produto_importado_etapas (tenant_id, produto_importado_id, ordem, rotulo, base, percentual, data_vencimento, cotacao)
    values (v_tenant, v_id, coalesce((rec->>'ordem')::int,0), nullif(rec->>'rotulo',''),
      coalesce(nullif(rec->>'base',''),'mercadoria'), coalesce((rec->>'percentual')::numeric,0),
      nullif(rec->>'data_vencimento','')::date, coalesce((rec->>'cotacao')::numeric,0));
  end loop;

  perform public._imp_recomputar_precos_modelo(v_id);
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.importar_produto_linha(_cabecalho jsonb, _variantes jsonb, _tipo text, _alvo_id uuid DEFAULT NULL::uuid, _criar_novo boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_id uuid;
  v_modelo_id uuid;
  v_nome text;
  v_grupo uuid;
  v_categoria uuid;
  v_sub1 uuid;
  v_sub2 uuid;
  v_empresa uuid;
  v_rep uuid;
  v_colecao uuid;
  v_linha uuid;
  v_cat_tecido uuid;
  v_material_avi uuid;
  v_tamanho_tipo text;
  v_ncm text;
  v_kw text;
  -- [importar fase B] campos de catalogo do CARD (modelos) e preco do COMPRADO.
  v_pa numeric;
  v_peso numeric;
  v_comp numeric;
  v_larg numeric;
  v_alt numeric;
  v_titulo text;
  v_desc text;
  v_preco_varejo numeric;
  v_preco_atacado numeric;
  v_card_venda numeric;
  v_card_atac numeric;
  v_tocar_v boolean;
  v_tocar_a boolean;
  v_mudou boolean := false;
  v_n int;
  v_existe_id uuid;
  v_existe_modelo uuid;
  r jsonb;
  v_cor uuid;
  v_apelido uuid;
  v_var_id uuid;
  v_max_ordem int;
  v_acao text := 'inalterado';
  v_novas int := 0;
  -- [fechamento 11.8 / I-1] complementar de produto COM card: mudou ENTRADA de custo / de preco (markup)?
  v_muda_custo boolean := false;
  v_muda_preco boolean := false;
  v_obrig jsonb := '{}'::jsonb;
  v_e2_mdl uuid;        -- [e2 grade]
  v_e2_fam text;        -- [e2 grade]
  v_e2_antes jsonb;     -- [e2 grade] retrato da grade gravada do produto ANTES do complementar
  v_e2_card uuid;       -- [e2 grade] card que o produto ja tinha antes do complementar
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant — operação não permitida' USING errcode = '42501';
  END IF;

  IF _tipo NOT IN ('revenda', 'importado') THEN
    RAISE EXCEPTION 'Tipo de produto inválido: % (use revenda ou importado).', _tipo USING errcode = 'P0001';
  END IF;
  -- módulo por tipo (mesmo gate das telas)
  IF _tipo = 'revenda' AND NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'Módulo Produto Acabado não habilitado para esta loja' USING errcode = '42501';
  END IF;
  IF _tipo = 'importado' AND NOT public.tenant_module_enabled('produto_importado') THEN
    RAISE EXCEPTION 'Módulo Produto Importado não está ativo para esta loja.' USING errcode = '42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR importar.
  PERFORM public._seg_exige_pagina('importar');

  -- [importar duplicatas] alvo escolhido e "criar novo" sao excludentes.
  IF _alvo_id IS NOT NULL AND COALESCE(_criar_novo, false) THEN
    RAISE EXCEPTION 'import_alvo_invalido: produto' USING errcode = 'P0001';
  END IF;

  v_nome := NULLIF(btrim(_cabecalho->>'nome'), '');
  IF v_nome IS NULL THEN RAISE EXCEPTION 'Informe o nome do produto.' USING errcode = 'P0001'; END IF;

  v_grupo     := NULLIF(_cabecalho->>'grupo_id','')::uuid;
  v_categoria := NULLIF(_cabecalho->>'categoria_id','')::uuid;
  v_sub1      := NULLIF(_cabecalho->>'subcategoria1_id','')::uuid;
  v_sub2      := NULLIF(_cabecalho->>'subcategoria2_id','')::uuid;
  v_empresa   := NULLIF(_cabecalho->>'empresa_id','')::uuid;
  v_rep       := NULLIF(_cabecalho->>'representante_id','')::uuid;
  v_colecao   := NULLIF(_cabecalho->>'colecao_id','')::uuid;
  v_linha        := NULLIF(_cabecalho->>'linha_id','')::uuid;
  v_cat_tecido   := NULLIF(_cabecalho->>'categoria_tecido_id','')::uuid;
  v_material_avi := NULLIF(_cabecalho->>'material_aviamento_id','')::uuid;
  -- [importar duplicatas] NCM e Keywords so entram quando a chave vem com texto (celula vazia nao apaga).
  v_ncm          := NULLIF(btrim(_cabecalho->>'ncm'), '');
  v_kw           := NULLIF(btrim(_cabecalho->>'keywords'), '');
  -- [importar fase B] campos de catalogo do CARD: chave ausente/vazia = MANTEM (nunca apaga). ATENCAO: `peso_kg` no cabecalho do
  -- IMPORTADO ja e o peso do PRODUTO (produtos_importados.peso_kg, logistica) - o peso do CARD (modelos.peso_kg) vem em `modelo_peso_kg`.
  v_pa     := NULLIF(btrim(_cabecalho->>'preco_anterior'), '')::numeric;
  v_peso   := NULLIF(btrim(_cabecalho->>'modelo_peso_kg'), '')::numeric;
  v_comp   := NULLIF(btrim(_cabecalho->>'comprimento_cm'), '')::numeric;
  v_larg   := NULLIF(btrim(_cabecalho->>'largura_cm'), '')::numeric;
  v_alt    := NULLIF(btrim(_cabecalho->>'altura_cm'), '')::numeric;
  v_titulo := NULLIF(btrim(_cabecalho->>'titulo_pagina'), '');
  v_desc   := NULLIF(btrim(_cabecalho->>'descricao_produto'), '');
  -- Preco de venda/atacado do COMPRADO = preco FIXO no produto (nunca modelos.preco_venda direto: e derivado). Vazio ou 0 = nao mexe.
  v_preco_varejo  := NULLIF(NULLIF(btrim(_cabecalho->>'preco_varejo'), '')::numeric, 0);
  v_preco_atacado := NULLIF(NULLIF(btrim(_cabecalho->>'preco_atacado'), '')::numeric, 0);
  -- "Tamanho em": NULL = nao veio (no criar vale 'letra'; no complementar MANTEM o do produto); validar IN ('letra','numero')
  v_tamanho_tipo := NULLIF(_cabecalho->>'tamanho_tipo','');
  IF v_tamanho_tipo IS NOT NULL AND v_tamanho_tipo NOT IN ('letra', 'numero') THEN
    RAISE EXCEPTION 'Tamanho em invalido: % (use letra ou numero).', v_tamanho_tipo USING errcode = 'P0001';
  END IF;

  -- grupo/categoria são obrigatórios na CRIAÇÃO (as RPCs de save exigem).
  IF v_grupo IS NULL OR v_categoria IS NULL THEN
    RAISE EXCEPTION 'Informe grupo e categoria do produto.' USING errcode = 'P0001';
  END IF;

  -- IDOR: cada FK do cabeçalho tem de ser da MESMA loja (fecha payload forjado).
  IF NOT EXISTS (SELECT 1 FROM grupos_produto g WHERE g.id = v_grupo AND g.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Grupo não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM categorias_produto c WHERE c.id = v_categoria AND c.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Categoria não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_sub1 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM subcategorias1_produto s WHERE s.id = v_sub1 AND s.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Subcategoria 1 não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_sub2 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM subcategorias2_produto s WHERE s.id = v_sub2 AND s.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Subcategoria 2 não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_empresa IS NOT NULL AND NOT EXISTS (SELECT 1 FROM empresas e WHERE e.id = v_empresa AND e.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Fornecedor não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_rep IS NOT NULL AND NOT EXISTS (SELECT 1 FROM representantes rp WHERE rp.id = v_rep AND rp.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Representante não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_colecao IS NOT NULL AND NOT EXISTS (SELECT 1 FROM colecoes cc WHERE cc.id = v_colecao AND cc.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Coleção não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_linha IS NOT NULL AND NOT EXISTS (SELECT 1 FROM linhas l WHERE l.id = v_linha AND l.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Linha nao pertence a loja.' USING errcode = 'P0001';
  END IF;
  IF v_cat_tecido IS NOT NULL AND NOT EXISTS (SELECT 1 FROM categorias_tecido ct WHERE ct.id = v_cat_tecido AND ct.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Categoria do tecido nao pertence a loja.' USING errcode = 'P0001';
  END IF;
  IF v_material_avi IS NOT NULL AND NOT EXISTS (SELECT 1 FROM materiais_aviamento ma WHERE ma.id = v_material_avi AND ma.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Material do aviamento nao pertence a loja.' USING errcode = 'P0001';
  END IF;

  -- cores das variantes têm de ser da loja.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) e
    WHERE NULLIF(e->>'cor_id','') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM cores c WHERE c.id = (e->>'cor_id')::uuid AND c.tenant_id = v_tenant)
  ) THEN
    RAISE EXCEPTION 'Cor base não pertence à loja.' USING errcode = 'P0001';
  END IF;
  -- apelido (se informado) tem de pertencer à cor base escolhida E à loja.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) e
    JOIN cores_apelido ca ON ca.id = (e->>'cor_apelido_id')::uuid
    WHERE NULLIF(e->>'cor_apelido_id','') IS NOT NULL
      AND (ca.tenant_id IS DISTINCT FROM v_tenant
           OR ca.cor_base_id IS DISTINCT FROM (e->>'cor_id')::uuid)
  ) THEN
    RAISE EXCEPTION 'Cor apelido não pertence à cor base informada (ou à loja).' USING errcode = 'P0001';
  END IF;

  -- =========================================================================
  -- Resolve o ALVO do upsert por NOME normalizado (produto acabado/importado NÃO têm unique de
  -- nome; a busca é a rede contra duplicar ao reimportar). NULL = criar.
  -- =========================================================================
  IF _alvo_id IS NOT NULL THEN
    -- [importar duplicatas] alvo ESCOLHIDO: tem de existir na tabela do _tipo E ser da loja (id de outra loja, de outro tipo
    -- ou inexistente = mesma recusa, sem oraculo).
    IF _tipo = 'revenda' THEN
      SELECT id, modelo_id INTO v_existe_id, v_existe_modelo FROM produtos_acabados
        WHERE id = _alvo_id AND tenant_id = v_tenant;
    ELSE
      SELECT id, modelo_id INTO v_existe_id, v_existe_modelo FROM produtos_importados
        WHERE id = _alvo_id AND tenant_id = v_tenant;
    END IF;
    IF v_existe_id IS NULL THEN
      RAISE EXCEPTION 'import_alvo_invalido: produto' USING errcode = 'P0001';
    END IF;
  ELSIF COALESCE(_criar_novo, false) THEN
    -- [importar duplicatas] "criar novo mesmo com nome igual": nao procura pelo nome, vai direto ao INSERT.
    v_existe_id := NULL;
    v_existe_modelo := NULL;
  ELSIF _tipo = 'revenda' THEN
    SELECT id, modelo_id INTO v_existe_id, v_existe_modelo FROM produtos_acabados
      WHERE tenant_id = v_tenant AND public._import_nome_norm(nome) = public._import_nome_norm(v_nome)
      ORDER BY created_at LIMIT 1;
  ELSE
    SELECT id, modelo_id INTO v_existe_id, v_existe_modelo FROM produtos_importados
      WHERE tenant_id = v_tenant AND public._import_nome_norm(nome) = public._import_nome_norm(v_nome)
      ORDER BY created_at LIMIT 1;
  END IF;

  -- [obrig 5B] confere os campos obrigatorios do card do produto que ja existe (so loja com a regra ligada). Ordem das travas: PRODUTO -> card (a das RPCs de produto): trava o produto e so depois fotografa o card.
  -- Produto novo e produto sem card (o card nasce nesta chamada) ficam com a lista vazia: nada a conferir.
  IF v_existe_modelo IS NOT NULL THEN
    -- [e2 grade] ordem unica de travas (card, CAD, card FOR UPDATE, produto FOR UPDATE) ANTES da primeira trava do produto; depois da trava le o modelo_id de novo (sumiu = nao encontrado; outro = conflito)
    PERFORM public._grade_comprado_travar(ARRAY[v_existe_modelo], CASE WHEN _tipo = 'revenda' THEN 'pa' ELSE 'pi' END, ARRAY[v_existe_id]);
    IF _tipo = 'revenda' THEN
      SELECT p.modelo_id INTO v_e2_mdl FROM produtos_acabados p WHERE p.id = v_existe_id AND p.tenant_id = v_tenant;
    ELSE
      SELECT p.modelo_id INTO v_e2_mdl FROM produtos_importados p WHERE p.id = v_existe_id AND p.tenant_id = v_tenant;
    END IF;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
    END IF;
    IF v_e2_mdl IS DISTINCT FROM v_existe_modelo THEN
      RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
    END IF;
    IF _tipo = 'revenda' THEN
      PERFORM 1 FROM produtos_acabados WHERE id = v_existe_id AND tenant_id = v_tenant FOR UPDATE;
    ELSE
      PERFORM 1 FROM produtos_importados WHERE id = v_existe_id AND tenant_id = v_tenant FOR UPDATE;
    END IF;
    v_obrig := public._obrig_antes(ARRAY(SELECT mo.id FROM modelos mo WHERE mo.id = v_existe_modelo AND mo.tenant_id = v_tenant));
  END IF;

  -- =========================================================================
  -- CRIAR (produto novo)
  -- =========================================================================
  IF v_existe_id IS NULL THEN
    IF _tipo = 'revenda' THEN
      INSERT INTO produtos_acabados (
        tenant_id, nome, ref, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        colecao_id, subcolecao, semana, empresa_id, representante_id, ref_fornecedor, composicao,
        grade_proporcao, qtd_total, valor_unitario, desconto_pct, insumos_total,
        markup_atacado, markup_varejo, foto_url,
        linha_id, categoria_tecido_id, material_aviamento_id, tamanho_tipo
      ) VALUES (
        v_tenant, v_nome, NULLIF(_cabecalho->>'ref',''), v_grupo, v_categoria, v_sub1, v_sub2,
        v_colecao, NULLIF(_cabecalho->>'subcolecao',''), NULLIF(_cabecalho->>'semana',''),
        v_empresa, v_rep, NULLIF(_cabecalho->>'ref_fornecedor',''), NULLIF(_cabecalho->>'composicao',''),
        COALESCE(_cabecalho->'grade_proporcao','{}'::jsonb),
        COALESCE(NULLIF(_cabecalho->>'qtd_total','')::int, 0),
        COALESCE(NULLIF(_cabecalho->>'valor_unitario','')::numeric, 0),
        COALESCE(NULLIF(_cabecalho->>'desconto_pct','')::numeric, 0),
        0,
        NULLIF(_cabecalho->>'markup_atacado','')::numeric,
        NULLIF(_cabecalho->>'markup_varejo','')::numeric,
        NULLIF(_cabecalho->>'foto_url',''),
        v_linha, v_cat_tecido, v_material_avi, COALESCE(v_tamanho_tipo, 'letra')
      ) RETURNING id INTO v_id;
    ELSE
      INSERT INTO produtos_importados (
        tenant_id, nome, ref, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        colecao_id, subcolecao, semana, empresa_id, representante_id, ref_fornecedor, composicao,
        grade_proporcao, qtd_total, foto_url, data_pedido, data_prevista, data_entrega,
        moeda_compra, moeda_intermediaria, valor_unitario_m1, cotacao_ref, peso_kg, transporte_m2,
        desconto_pct, cotacao_final, markup_atacado, markup_varejo,
        linha_id, categoria_tecido_id, material_aviamento_id, tamanho_tipo
      ) VALUES (
        v_tenant, v_nome, NULLIF(_cabecalho->>'ref',''), v_grupo, v_categoria, v_sub1, v_sub2,
        v_colecao, NULLIF(_cabecalho->>'subcolecao',''), NULLIF(_cabecalho->>'semana',''),
        v_empresa, v_rep, NULLIF(_cabecalho->>'ref_fornecedor',''), NULLIF(_cabecalho->>'composicao',''),
        COALESCE(_cabecalho->'grade_proporcao','{}'::jsonb),
        COALESCE(NULLIF(_cabecalho->>'qtd_total','')::int, 0),
        NULLIF(_cabecalho->>'foto_url',''),
        NULLIF(_cabecalho->>'data_pedido','')::date, NULLIF(_cabecalho->>'data_prevista','')::date, NULLIF(_cabecalho->>'data_entrega','')::date,
        COALESCE(NULLIF(_cabecalho->>'moeda_compra',''),'RMB'), NULLIF(_cabecalho->>'moeda_intermediaria',''),
        COALESCE(NULLIF(_cabecalho->>'valor_unitario_m1','')::numeric, 0),
        COALESCE(NULLIF(_cabecalho->>'cotacao_ref','')::numeric, 0),
        COALESCE(NULLIF(_cabecalho->>'peso_kg','')::numeric, 0),
        COALESCE(NULLIF(_cabecalho->>'transporte_m2','')::numeric, 0),
        COALESCE(NULLIF(_cabecalho->>'desconto_pct','')::numeric, 0),
        COALESCE(NULLIF(_cabecalho->>'cotacao_final','')::numeric, 0),
        NULLIF(_cabecalho->>'markup_atacado','')::numeric,
        NULLIF(_cabecalho->>'markup_varejo','')::numeric,
        v_linha, v_cat_tecido, v_material_avi, COALESCE(v_tamanho_tipo, 'letra')
      ) RETURNING id INTO v_id;
    END IF;
    v_acao := 'criado';
  ELSE
    -- =======================================================================
    -- COMPLEMENTAR (produto já existe) — atualiza cabeçalho com COALESCE (não zera vazio).
    -- =======================================================================
    v_id := v_existe_id;
    v_e2_card := v_existe_modelo;  -- [e2 grade]
    v_e2_fam := CASE WHEN _tipo = 'revenda' THEN 'pa' ELSE 'pi' END;
    v_e2_antes := public._grade_comprado_produto_foto(v_e2_fam, v_id);
    -- [fechamento 11.8 / I-1] O complementar mexe em ENTRADAS de custo/preco do produto (valor_unitario, desconto, markups; importado:
    -- valor_unitario_m1, cotacoes, peso, transporte, moedas, qtd_total, grade). Se o produto JA TEM card (v_existe_modelo), isso e
    -- escrita de usuario no custo/preco do card e respeita o fechamento (mesma regra do Salvar do produto):
    --   (1) ANTES do UPDATE: se muda ENTRADA DE CUSTO -> _custo_fechado_barra(card, true) = 42501 custo_fechado (custo fechado);
    --   (2) DEPOIS do UPDATE: recompute do preco do card (a guarda de RESULTADO do 150000 barra preco_fechado se muda canal fechado;
    --       com card aberto o preco do card acompanha o produto em vez de ficar preso).
    -- So morde quando o valor DE FATO muda (reimportar a mesma planilha passa). Produto SEM card e criacao: nada aqui (card novo nasce aberto).
    IF v_existe_modelo IS NOT NULL THEN
      IF _tipo = 'revenda' THEN
        SELECT (valor_unitario IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'valor_unitario','')::numeric, valor_unitario))
            OR (desconto_pct   IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'desconto_pct','')::numeric, desconto_pct)),
               (markup_atacado IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'markup_atacado','')::numeric, markup_atacado))
            OR (markup_varejo  IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'markup_varejo','')::numeric, markup_varejo))
          INTO v_muda_custo, v_muda_preco
          FROM produtos_acabados WHERE id = v_id AND tenant_id = v_tenant;
      ELSE
        SELECT (valor_unitario_m1 IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'valor_unitario_m1','')::numeric, valor_unitario_m1))
            OR (cotacao_ref       IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'cotacao_ref','')::numeric, cotacao_ref))
            OR (cotacao_final     IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'cotacao_final','')::numeric, cotacao_final))
            OR (peso_kg           IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'peso_kg','')::numeric, peso_kg))
            OR (transporte_m2     IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'transporte_m2','')::numeric, transporte_m2))
            OR (desconto_pct      IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'desconto_pct','')::numeric, desconto_pct))
            OR (moeda_compra      IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'moeda_compra',''), moeda_compra))
            OR (moeda_intermediaria IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'moeda_intermediaria',''), moeda_intermediaria))
            OR (qtd_total         IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'qtd_total','')::int, qtd_total))
            OR (grade_proporcao   IS DISTINCT FROM (CASE WHEN _cabecalho ? 'grade_proporcao' AND _cabecalho->'grade_proporcao' <> '{}'::jsonb
                                                         THEN _cabecalho->'grade_proporcao' ELSE grade_proporcao END)),
               (markup_atacado IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'markup_atacado','')::numeric, markup_atacado))
            OR (markup_varejo  IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'markup_varejo','')::numeric, markup_varejo))
          INTO v_muda_custo, v_muda_preco
          FROM produtos_importados WHERE id = v_id AND tenant_id = v_tenant;
      END IF;
      v_muda_custo := COALESCE(v_muda_custo, false);
      v_muda_preco := COALESCE(v_muda_preco, false);
      IF v_muda_custo THEN
        PERFORM public._custo_fechado_barra(v_existe_modelo, true);
      END IF;
    END IF;
    IF _tipo = 'revenda' THEN
      UPDATE produtos_acabados SET
        grupo_id         = COALESCE(v_grupo, grupo_id),
        categoria_id     = COALESCE(v_categoria, categoria_id),
        subcategoria1_id = COALESCE(v_sub1, subcategoria1_id),
        subcategoria2_id = COALESCE(v_sub2, subcategoria2_id),
        colecao_id       = COALESCE(v_colecao, colecao_id),
        subcolecao       = COALESCE(NULLIF(_cabecalho->>'subcolecao',''), subcolecao),
        semana           = COALESCE(NULLIF(_cabecalho->>'semana',''), semana),
        empresa_id       = COALESCE(v_empresa, empresa_id),
        representante_id = COALESCE(v_rep, representante_id),
        ref_fornecedor   = COALESCE(NULLIF(_cabecalho->>'ref_fornecedor',''), ref_fornecedor),
        composicao       = COALESCE(NULLIF(_cabecalho->>'composicao',''), composicao),
        grade_proporcao  = CASE WHEN _cabecalho ? 'grade_proporcao' AND _cabecalho->'grade_proporcao' <> '{}'::jsonb
                                THEN _cabecalho->'grade_proporcao' ELSE grade_proporcao END,
        qtd_total        = COALESCE(NULLIF(_cabecalho->>'qtd_total','')::int, qtd_total),
        valor_unitario   = COALESCE(NULLIF(_cabecalho->>'valor_unitario','')::numeric, valor_unitario),
        desconto_pct     = COALESCE(NULLIF(_cabecalho->>'desconto_pct','')::numeric, desconto_pct),
        markup_atacado   = COALESCE(NULLIF(_cabecalho->>'markup_atacado','')::numeric, markup_atacado),
        markup_varejo    = COALESCE(NULLIF(_cabecalho->>'markup_varejo','')::numeric, markup_varejo),
        foto_url         = COALESCE(NULLIF(_cabecalho->>'foto_url',''), foto_url),
        linha_id              = COALESCE(v_linha, linha_id),
        categoria_tecido_id   = COALESCE(v_cat_tecido, categoria_tecido_id),
        material_aviamento_id = COALESCE(v_material_avi, material_aviamento_id),
        tamanho_tipo          = COALESCE(v_tamanho_tipo, tamanho_tipo),
        updated_at       = now()
      WHERE id = v_id AND tenant_id = v_tenant;
    ELSE
      UPDATE produtos_importados SET
        grupo_id            = COALESCE(v_grupo, grupo_id),
        categoria_id        = COALESCE(v_categoria, categoria_id),
        subcategoria1_id    = COALESCE(v_sub1, subcategoria1_id),
        subcategoria2_id    = COALESCE(v_sub2, subcategoria2_id),
        colecao_id          = COALESCE(v_colecao, colecao_id),
        subcolecao          = COALESCE(NULLIF(_cabecalho->>'subcolecao',''), subcolecao),
        semana              = COALESCE(NULLIF(_cabecalho->>'semana',''), semana),
        empresa_id          = COALESCE(v_empresa, empresa_id),
        representante_id    = COALESCE(v_rep, representante_id),
        ref_fornecedor      = COALESCE(NULLIF(_cabecalho->>'ref_fornecedor',''), ref_fornecedor),
        composicao          = COALESCE(NULLIF(_cabecalho->>'composicao',''), composicao),
        grade_proporcao     = CASE WHEN _cabecalho ? 'grade_proporcao' AND _cabecalho->'grade_proporcao' <> '{}'::jsonb
                                   THEN _cabecalho->'grade_proporcao' ELSE grade_proporcao END,
        qtd_total           = COALESCE(NULLIF(_cabecalho->>'qtd_total','')::int, qtd_total),
        foto_url            = COALESCE(NULLIF(_cabecalho->>'foto_url',''), foto_url),
        data_pedido         = COALESCE(NULLIF(_cabecalho->>'data_pedido','')::date, data_pedido),
        data_prevista       = COALESCE(NULLIF(_cabecalho->>'data_prevista','')::date, data_prevista),
        data_entrega        = COALESCE(NULLIF(_cabecalho->>'data_entrega','')::date, data_entrega),
        moeda_compra        = COALESCE(NULLIF(_cabecalho->>'moeda_compra',''), moeda_compra),
        moeda_intermediaria = COALESCE(NULLIF(_cabecalho->>'moeda_intermediaria',''), moeda_intermediaria),
        valor_unitario_m1   = COALESCE(NULLIF(_cabecalho->>'valor_unitario_m1','')::numeric, valor_unitario_m1),
        cotacao_ref         = COALESCE(NULLIF(_cabecalho->>'cotacao_ref','')::numeric, cotacao_ref),
        peso_kg             = COALESCE(NULLIF(_cabecalho->>'peso_kg','')::numeric, peso_kg),
        transporte_m2       = COALESCE(NULLIF(_cabecalho->>'transporte_m2','')::numeric, transporte_m2),
        desconto_pct        = COALESCE(NULLIF(_cabecalho->>'desconto_pct','')::numeric, desconto_pct),
        cotacao_final       = COALESCE(NULLIF(_cabecalho->>'cotacao_final','')::numeric, cotacao_final),
        markup_atacado      = COALESCE(NULLIF(_cabecalho->>'markup_atacado','')::numeric, markup_atacado),
        markup_varejo       = COALESCE(NULLIF(_cabecalho->>'markup_varejo','')::numeric, markup_varejo),
        linha_id              = COALESCE(v_linha, linha_id),
        categoria_tecido_id   = COALESCE(v_cat_tecido, categoria_tecido_id),
        material_aviamento_id = COALESCE(v_material_avi, material_aviamento_id),
        tamanho_tipo          = COALESCE(v_tamanho_tipo, tamanho_tipo),
        updated_at          = now()
      WHERE id = v_id AND tenant_id = v_tenant;
    END IF;
    -- [fechamento 11.8 / I-1] (2) recompute do preco do card (a guarda de resultado barra preco_fechado se muda canal fechado).
    IF v_existe_modelo IS NOT NULL AND (v_muda_custo OR v_muda_preco) THEN
      IF _tipo = 'revenda' THEN
        PERFORM public._pa_recomputar_precos_modelo(v_id);
      ELSE
        PERFORM public._imp_recomputar_precos_modelo(v_id);
      END IF;
      v_mudou := true;
    END IF;
  END IF;

  -- =========================================================================
  -- Variantes: adiciona por (cor, apelido) as que faltam (não recria o que já existe).
  -- Ordem nova = max(ordem) + 1 (respeita UNIQUE(produto, ordem)).
  -- =========================================================================
  IF _tipo = 'revenda' THEN
    SELECT COALESCE(MAX(ordem), -1) INTO v_max_ordem FROM produto_acabado_variantes WHERE produto_acabado_id = v_id;
  ELSE
    SELECT COALESCE(MAX(ordem), -1) INTO v_max_ordem FROM produto_importado_variantes WHERE produto_importado_id = v_id;
  END IF;

  FOR r IN SELECT e FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) e
           WHERE NULLIF(e->>'cor_id','') IS NOT NULL
  LOOP
    v_cor := (r->>'cor_id')::uuid;
    v_apelido := NULLIF(r->>'cor_apelido_id','')::uuid;

    IF _tipo = 'revenda' THEN
      SELECT id INTO v_var_id FROM produto_acabado_variantes
        WHERE produto_acabado_id = v_id AND cor_id = v_cor AND cor_apelido_id IS NOT DISTINCT FROM v_apelido
        LIMIT 1;
    ELSE
      SELECT id INTO v_var_id FROM produto_importado_variantes
        WHERE produto_importado_id = v_id AND cor_id = v_cor AND cor_apelido_id IS NOT DISTINCT FROM v_apelido
        LIMIT 1;
    END IF;

    IF NOT FOUND THEN
      v_max_ordem := v_max_ordem + 1;
      IF _tipo = 'revenda' THEN
        INSERT INTO produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, cor_id, cor_apelido_id, peso, qtd)
        VALUES (v_tenant, v_id, v_max_ordem, v_cor, v_apelido,
                COALESCE(NULLIF(r->>'peso','')::numeric, 0), COALESCE(NULLIF(r->>'qtd','')::int, 0));
      ELSE
        INSERT INTO produto_importado_variantes (tenant_id, produto_importado_id, ordem, cor_id, cor_apelido_id, peso, qtd)
        VALUES (v_tenant, v_id, v_max_ordem, v_cor, v_apelido,
                COALESCE(NULLIF(r->>'peso','')::numeric, 0), COALESCE(NULLIF(r->>'qtd','')::int, 0));
      END IF;
      v_novas := v_novas + 1;
    END IF;
  END LOOP;

  -- [e2 grade] complementar: a grade do produto MUDOU (total, proporcao ou cor nova)? Com pedido ou recebimento recusa (a linha inteira volta); sem eles, o card que o produto ja tinha acompanha.
  IF v_e2_antes IS NOT NULL AND public._grade_comprado_produto_foto(v_e2_fam, v_id) IS DISTINCT FROM v_e2_antes THEN
    PERFORM public._grade_comprado_exige_livre(v_e2_fam, v_id);
    IF v_e2_card IS NOT NULL THEN
      PERFORM public._grade_comprado_produto_para_card(v_e2_fam, v_id, 'Grade espelhada do produto (importacao)');
    END IF;
  END IF;

  -- =========================================================================
  -- Card-espelho em modelos (o que faz o produto aparecer no Planejamento). Só cria se ainda
  -- não existe — os _core são idempotentes (RAISE se já tem card), então guardamos aqui.
  -- A Linha ja esta gravada no produto ACIMA; _criar_card_*_core herda `linha_id` do produto.
  -- =========================================================================
  IF _tipo = 'revenda' THEN
    SELECT modelo_id INTO v_existe_modelo FROM produtos_acabados WHERE id = v_id;
    IF v_existe_modelo IS NULL THEN
      v_modelo_id := public._criar_card_produto_acabado_core(v_id);
    ELSE
      v_modelo_id := v_existe_modelo;
    END IF;
  ELSE
    SELECT modelo_id INTO v_existe_modelo FROM produtos_importados WHERE id = v_id;
    IF v_existe_modelo IS NULL THEN
      v_modelo_id := public._criar_card_produto_importado_core(v_id);
    ELSE
      v_modelo_id := v_existe_modelo;
    END IF;
  END IF;

  -- NCM, Keywords e (Fase B) preco anterior/dimensoes/titulo/descricao moram no CARD (modelos), nao nos produtos. So gravam quando a
  -- chave vem com valor: ausente/vazia = MANTEM o do card. 1 UPDATE so, e so se algo de fato muda; o UPDATE de modelos dispara os
  -- gatilhos normais - trava da Integracao (42501 integracao_travado: <campo>), gate S5 do preco anterior (42501 sem a secao
  -- criacao_planejamento:preco_venda), CHECK >= 0 das dimensoes - e NADA disso e engolido (sobe como esta; a linha vira erro no relato).
  IF v_modelo_id IS NOT NULL AND (v_ncm IS NOT NULL OR v_kw IS NOT NULL OR v_pa IS NOT NULL OR v_peso IS NOT NULL OR v_comp IS NOT NULL
                                  OR v_larg IS NOT NULL OR v_alt IS NOT NULL OR v_titulo IS NOT NULL OR v_desc IS NOT NULL) THEN
    UPDATE modelos SET
      ncm = COALESCE(v_ncm, ncm), keywords = COALESCE(v_kw, keywords),
      preco_anterior = COALESCE(v_pa, preco_anterior), peso_kg = COALESCE(v_peso, peso_kg),
      comprimento_cm = COALESCE(v_comp, comprimento_cm), largura_cm = COALESCE(v_larg, largura_cm), altura_cm = COALESCE(v_alt, altura_cm),
      titulo_pagina = COALESCE(v_titulo, titulo_pagina), descricao_produto = COALESCE(v_desc, descricao_produto)
      WHERE id = v_modelo_id AND tenant_id = v_tenant
        AND (ncm IS DISTINCT FROM COALESCE(v_ncm, ncm) OR keywords IS DISTINCT FROM COALESCE(v_kw, keywords)
             OR preco_anterior IS DISTINCT FROM COALESCE(v_pa, preco_anterior) OR peso_kg IS DISTINCT FROM COALESCE(v_peso, peso_kg)
             OR comprimento_cm IS DISTINCT FROM COALESCE(v_comp, comprimento_cm) OR largura_cm IS DISTINCT FROM COALESCE(v_larg, largura_cm)
             OR altura_cm IS DISTINCT FROM COALESCE(v_alt, altura_cm) OR titulo_pagina IS DISTINCT FROM COALESCE(v_titulo, titulo_pagina)
             OR descricao_produto IS DISTINCT FROM COALESCE(v_desc, descricao_produto));
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n > 0 THEN v_mudou := true; END IF;
  END IF;

  -- [importar fase B] PRECO do comprado = preco FIXO no produto, pelo MESMO _core do salvar_precos_fixo_produto_* (liga a GUC
  -- app.preco_comprado_sistema e recomputa o card; o card ja existe aqui). So toca o canal que veio preenchido E difere do preco
  -- atual do card (reimportar a mesma planilha nao troca markup por preco fixo calado). O _core NAO tem o portao de permissao (ele
  -- mora no wrapper): confere-se aqui, por canal (varejo = preco_venda, atacado = preco_atacado; super admin passa; 42501 sobe).
  IF v_modelo_id IS NOT NULL AND (v_preco_varejo IS NOT NULL OR v_preco_atacado IS NOT NULL) THEN
    SELECT preco_venda, preco_atacado INTO v_card_venda, v_card_atac FROM modelos WHERE id = v_modelo_id AND tenant_id = v_tenant;
    v_tocar_v := v_preco_varejo IS NOT NULL AND round(v_preco_varejo, 2) IS DISTINCT FROM round(v_card_venda, 2);
    v_tocar_a := v_preco_atacado IS NOT NULL AND round(v_preco_atacado, 2) IS DISTINCT FROM round(v_card_atac, 2);
    IF v_tocar_v AND NOT public._pode_editar_preco('criacao_planejamento:preco_venda') THEN
      RAISE EXCEPTION 'sem_permissao_pagina: criacao_planejamento:preco_venda' USING errcode = '42501';
    END IF;
    IF v_tocar_a AND NOT public._pode_editar_preco('criacao_planejamento:preco_atacado') THEN
      RAISE EXCEPTION 'sem_permissao_pagina: criacao_planejamento:preco_atacado' USING errcode = '42501';
    END IF;
    IF v_tocar_v OR v_tocar_a THEN
      IF _tipo = 'revenda' THEN
        PERFORM public._salvar_precos_fixo_produto_acabado_core(v_id, v_tocar_a, v_preco_atacado, v_tocar_v, v_preco_varejo);
      ELSE
        PERFORM public._salvar_precos_fixo_produto_importado_core(v_id, v_tocar_a, v_preco_atacado, v_tocar_v, v_preco_varejo);
      END IF;
      v_mudou := true;
    END IF;
  END IF;

  -- ação final p/ o relatório
  IF v_acao <> 'criado' THEN
    v_acao := CASE WHEN v_novas > 0 OR v_mudou THEN 'complementado' ELSE 'inalterado' END;
  END IF;

  -- [obrig 5B rebase] o preco FIXO do comprado nao conta como "outra mudanca" nesta chamada (C12). Para cada chave abaixo a foto de antes recebe o valor de agora SO quando a chave de PAR esta preenchida agora. Preco fixo: o par e ele mesmo (trocar o valor do preco nao e outra mudanca; preco ESVAZIADO, inclusive o sub-centavo que grava 0,00, fica como era e segue contando como mudanca, que e recusada). Markup: o par e o preco fixo do MESMO canal (varejo com varejo, atacado com atacado) e so vale quando o markup ficou vazio agora (o gravador do preco fixo zera o markup do canal e o produto continua com preco); markup que some sem preco fixo no lugar segue contando. A condicao do preco continua julgada no estado FINAL
  IF v_obrig <> '{}'::jsonb THEN
    SELECT coalesce(jsonb_object_agg(a.key, CASE WHEN coalesce((a.value ->> 'c')::boolean, false)
                                                 THEN jsonb_set(a.value, '{r}', (a.value -> 'r')
                                                                 || coalesce((SELECT jsonb_object_agg(p.chave, f.rf -> p.chave)
                                                                                FROM (SELECT public._obrig_retrato(a.key::uuid) AS rf) AS f
                                                                               CROSS JOIN (VALUES
                                                                                       ('pa:preco_atacado_fixo', 'pa:preco_atacado_fixo', false), ('pa:preco_varejo_fixo', 'pa:preco_varejo_fixo', false),
                                                                                       ('pi:preco_atacado_fixo', 'pi:preco_atacado_fixo', false), ('pi:preco_varejo_fixo', 'pi:preco_varejo_fixo', false),
                                                                                       ('pa:markup_atacado', 'pa:preco_atacado_fixo', true), ('pa:markup_varejo', 'pa:preco_varejo_fixo', true),
                                                                                       ('pi:markup_atacado', 'pi:preco_atacado_fixo', true), ('pi:markup_varejo', 'pi:preco_varejo_fixo', true)
                                                                                     ) AS p(chave, par, vazia)
                                                                              WHERE (f.rf -> p.chave) IS NOT NULL
                                                                                AND (f.rf -> p.par) IS NOT NULL AND (f.rf -> p.par) <> 'null'::jsonb
                                                                                AND (NOT p.vazia OR (f.rf -> p.chave) = 'null'::jsonb)), '{}'::jsonb))
                                                 ELSE a.value END), '{}'::jsonb)
      INTO v_obrig
      FROM jsonb_each(v_obrig) AS a;
  END IF;
  -- [obrig 5B rebase fim]
  -- [obrig 5B] trava DURA (R2/R7, sem a regra 3): a linha so grava se nenhum obrigatorio ficar vazio; a recusa desfaz a linha inteira (produto, variantes e card)
  PERFORM public._obrig_depois(v_obrig, false);

  RETURN jsonb_build_object('produto_id', v_id, 'modelo_id', v_modelo_id, 'acao', v_acao, 'variantes_novas', v_novas);
END $function$;

CREATE OR REPLACE FUNCTION public.salvar_explosao(_cad_id uuid, _variantes jsonb DEFAULT '[]'::jsonb, _aviamentos jsonb DEFAULT '[]'::jsonb, _etiquetas jsonb DEFAULT '[]'::jsonb, _rev_base integer DEFAULT NULL::integer, _enviar boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_modelo uuid; v_sd text; v_sp text; v_rev integer; v_baixa jsonb := jsonb_build_object('deficit', '[]'::jsonb);
  v_antes jsonb; v_depois jsonb; v_diff jsonb;
  v_ja boolean; v_det text; v_vz0 jsonb; v_vz1 jsonb; v_novo_avi jsonb; v_novo_etq jsonb;
  v_env0 boolean; v_env boolean; v_fb0 jsonb; v_fb1 jsonb; v_cor0 jsonb; v_mudou boolean := false;
  v_dif boolean := false;  -- [e2 grade]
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
    -- (998700) card em Reprovado (Desenvolvimento OU Planejamento) NAO vai ao PCP: a mesma regra do 1o envio e do Reenviar pelo botao (so o Salvar comum, com ou sem confirmacao, segue livre: R5/D5). Vem ANTES dos obrigatorios
    -- (Reprovado nao exige campo: a mensagem certa e a do Reprovado) e ANTES de qualquer gravacao. A linha do card fica trancada (sem barrar quem so cria linhas filhas) ate o fim da transacao: quem manda o card para Reprovado ao mesmo tempo
    -- ou espera este envio acabar (e o card segue como "enviado e depois reprovado") ou ja terminou e a leitura abaixo o ve. A linha do card e a ULTIMA da ordem de travas (chave do card -> corte da loja -> linha do produto -> linha do card).
    IF v_modelo IS NOT NULL THEN
      SELECT m.status_desenvolvimento, m.status_planejamento INTO v_sd, v_sp FROM public.modelos m WHERE m.id = v_modelo FOR NO KEY UPDATE;
      IF public._kanban_norm(v_sd) = 'reprovado' OR public._kanban_norm(v_sp) = 'reprovado' THEN
        RAISE EXCEPTION 'card_reprovado_pcp: %', v_modelo USING ERRCODE = 'P0001';
      END IF;
    END IF;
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
    -- [e2 grade P2] card comprado cuja grade planejada difere da da Explosao ja enviada: o Salvar conta como mudanca de baixa (so confirmando, com _enviar, a planejada passa a ser a do card)
    v_dif := public._grade_comprado_explosao_difere(_cad_id);
    v_mudou := v_fb0 IS DISTINCT FROM v_fb1 OR v_dif;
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
  IF v_env AND coalesce(_enviar, false) AND v_dif THEN
    -- [e2 grade P2] a confirmacao de sempre: a planejada (e a real provisoria) passa a ser a do card ANTES de refazer a baixa; a mudanca da grade fica na Auditoria em dois registros (planejada e real provisoria), o registro critico da baixa segue como esta
    PERFORM public._grade_comprado_explosao(v_modelo, true);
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
END; $function$;

REVOKE EXECUTE ON FUNCTION public._grade_comprado_explosao_difere(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_diff(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_explosao(uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_produto_foto(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_exige_livre(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_produto_para_card(text, uuid, text) FROM PUBLIC, anon, authenticated;

-- Pos-condicao: md5 de cada funcao, ACL das redefinidas igual a de antes, novas DEFINER com search_path = public e EXECUTE fechado para PUBLIC, anon e authenticated (inv. 9)
DO $pos$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public.salvar_produto_acabado(uuid,jsonb,jsonb)', '12c4f8fbdc620871bb7b6bbedabc58a4'),
      ('public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)', 'a36946c6782c9fbf9a237c5f02d1ff1c'),
      ('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)', 'c5c35ad97f4fc5dacea074efda618c04'),
      ('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)', '09bd2e9dfb84de6bc98971b1c7c9a06a'),
      ('public._salvar_produto_acabado_com_preco_core(uuid,jsonb,jsonb,integer,jsonb)', '4e60caec376022b368ff60e59b4082fc'),
      ('public._salvar_produto_acabado_core(uuid,jsonb,jsonb)', '56b6973824abe1deced20d8b023d5442'),
      ('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)', 'bed58cba6d0781a23d6803d4e2163535'),
      ('public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)', 'dcf34d609f5c62dc5706981e026243ac'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', '5ae9379a08a446a1c13ad3a1f6c2a3c6')) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9972_pos: % nao ficou no texto esperado', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF coalesce((SELECT string_agg(x.sig || '=' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(x.sig)), ''), E'\n' ORDER BY x.sig)
         FROM (VALUES
      ('public.salvar_produto_acabado(uuid,jsonb,jsonb)'),
      ('public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)'),
      ('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)'),
      ('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)'),
      ('public._salvar_produto_acabado_com_preco_core(uuid,jsonb,jsonb,integer,jsonb)'),
      ('public._salvar_produto_acabado_core(uuid,jsonb,jsonb)'),
      ('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)'),
      ('public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)')) AS x(sig)), '') IS DISTINCT FROM coalesce(current_setting('e2g9972.acl', true), '') THEN
    RAISE EXCEPTION 'e2g9972_pos: a ACL das funcoes redefinidas mudou' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_explosao_difere(uuid)', '2cde629e74fe8d25b60e4ed52dda5241'),
      ('public._grade_comprado_diff(jsonb,jsonb)', 'f41be9c8af4c7209661a60226446bfe0'),
      ('public._grade_comprado_explosao(uuid,boolean)', '0e06df5333b68377e205775fa483e816'),
      ('public._grade_comprado_produto_foto(text,uuid)', 'def694a70e25f99b725d0b0aed52456f'),
      ('public._grade_comprado_exige_livre(text,uuid)', '29d0737fedaa4351c6fd3eed26edb36e'),
      ('public._grade_comprado_produto_para_card(text,uuid,text)', 'fd1b674f89ded2afbb654f0dae6990ce')) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9972_pos: % nao ficou no texto esperado', f.sig USING ERRCODE = 'P0001';
    END IF;
    IF NOT (SELECT p.prosecdef AND p.proconfig::text = '{search_path=public}' FROM pg_proc p WHERE p.oid = to_regprocedure(f.sig)) THEN
      RAISE EXCEPTION 'e2g9972_pos: % sem DEFINER ou sem search_path = public', f.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('public', to_regprocedure(f.sig), 'EXECUTE')
       OR has_function_privilege('anon', to_regprocedure(f.sig), 'EXECUTE')
       OR has_function_privilege('authenticated', to_regprocedure(f.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'e2g9972_pos: % ficou com EXECUTE aberto (inv. 9)', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
