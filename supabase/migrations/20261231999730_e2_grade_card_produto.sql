-- E2: GRADE DO PRODUTO ACABADO/IMPORTADO <-> CARD EM MAO DUPLA (Deploy E, parte d) - Tarefa 3: card -> produto (20261231999730).
-- GERADA por .superpowers/sdd/2026-12-26-grade-pa-pi/mig/gerar-e2.mjs (alvo 730) a partir do texto VIVO (pg_get_functiondef) da copia - NUNCA editar os corpos a mao (mude o gerador e gere de novo).
-- O QUE FAZ: 6 funcoes internas NOVAS (EXECUTE fechado) + 9 funcoes REDEFINIDAS (texto vivo + trocas exatas):
--   novas: _grade_comprado_foto_card, _grade_comprado_estado_card, _grade_comprado_travar_card, _grade_comprado_card_para_produto, _grade_comprado_exige_linhas, _grade_comprado_origem_trava.
--   Card -> produto: o Salvar de um card COMPRADO (revenda ou importado) pelo Sheet (grade e BOM), pela Lista, pelo Exportar e pelo CAD grava a mesma grade no produto: so as cores cuja linha MUDOU neste Salvar
--     (antes x agora) levam a quantidade nova (a soma da linha; linha que sumiu ou zerou = 0; peso, cor e distribuicao intactos), a quantidade total do produto e o recalculo de preco do proprio produto; a
--     Explosao nao enviada acompanha (no CAD o proprio nucleo regrava as linhas dela). Nada mudou = nada grava. Com pedido encomendado recusa P0001 'grade_pela_oc: <numero>'; com recebimento ou controle de qualidade
--     confirmado, 'grade_real_existe'; linha fora da proporcao do produto, 'grade_fora_proporcao: v<n> esperado <json>'; peca numa cor sem variante, 'grade_cor_sem_variante: v<n>'. Tudo ou nada (mesma transacao).
--   O CAD de card comprado nunca poda (nao tem Tecido 1), preserva a grade real com recebimento e, ja enviado ao PCP e sem recebimento, deixa as linhas da Explosao como estao (P2).
--   Aplicar a simulacao de tecido num card comprado recusa P0001 'sim_so_card_interno' (desvio consciente da tabela 6.6 da spec, ruling do coordenador). Auditoria: 1 evento por Salvar com autor, hora e motivo,
--     chaves 'Grade v<n> <tamanho>' (visiveis a quem nao ve custo) e a quantidade total; nome de cor so da loja do produto. Os wrappers da Lista, do Exportar, do Sheet BOM e da Lista inicial travam pela ordem unica antes das travas deles.
--   Troca de origem pelo Salvar do Sheet (salvar_card_planejamento): com produto ligado em estado de pedido ou de recebimento recusa P0001 'origem_com_oc' (regra "sem OC" do dono, antes so da tela); a troca de comprado para interno
--     na MESMA chamada em que a grade do card muda recusa P0001 'origem_e_grade_juntas' (nada grava; troca sem mudar a grade passa, como a tela faz hoje).
--   Rede no banco (ruling T3-r1c): o gatilho trg_aac_e2_origem_oc (BEFORE UPDATE OF origem em modelos, so quando a origem muda) recusa P0001 'origem_com_oc' para QUALQUER escritor (Editar em massa, UPDATE direto,
--     Salvar do Sheet) quando o produto ligado ao card tem pedido ou recebimento; sem trava dentro do gatilho. Falha fechada em variante_numero (ruling T3-s1): no card COMPRADO, linha da grade (Sheet, Lista, CAD,
--     troca de origem) com variante_numero que nao seja inteiro puro de 1 a 9 digitos recusa P0001 'grade_linhas_invalidas' antes de gravar (o ::integer do gravador aceitaria ' 2' e '+2'); card interno intacto.
-- TRAVAS / JANELA: CREATE OR REPLACE FUNCTION (sem trava de tabela) e 1 CREATE TRIGGER em public.modelos (trava SHARE ROW EXCLUSIVE da tabela por milissegundos: bloqueia gravacao, nao leitura; lock_timeout 1500ms - se
--   houver gravacao longa em curso a ida desiste com 55P03 e basta repetir). Banco ANTES do site. Aceita cada funcao redefinida no ANTES ou no DEPOIS e o gatilho ja criado (idempotente).
-- VOLTA: supabase/rollback/20261231999730_e2_grade_card_produto_down.sql (FREIO: devolve os 9 textos de ANTES e apaga o gatilho; as novas ficam inertes) e supabase/rollback/20261231999730_e2_grade_card_produto_down_drop.sql (apaga as novas; exige SET app.confirmo_apagar_e2_grade='sim'). LIFO: antes da 999720_down e da 999710_down
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public._salvar_grade_revenda_core(uuid,jsonb,integer)
--     ANTES  5b28bacde0a2b66db319627430892206
--     DEPOIS fd9fc52896cc4fec8072371a8edd7193
--   public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)
--     ANTES  75c452b668becb51a3e873c831ac8478
--     DEPOIS 7c3c0fbc506952e1f338806a6eef1c8f
--   public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)
--     ANTES  bfdc37242949bbdfe027edadad6bede9
--     DEPOIS a2770de6fd9b977e923df8ee86d8c52d
--   public._aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)
--     ANTES  8cf90aad9010a88fc10cdd60d10c221c
--     DEPOIS 3b665f6b4fe47366cf785a119106541d
--   public.salvar_grade_revenda(uuid,jsonb,integer)
--     ANTES  2172a08c7047499bee90e50db9a7bb9b
--     DEPOIS 14c47d17a808c6799e966a2f8690430f
--   public.exportar_salvar_grades(jsonb)
--     ANTES  164a69f858507805bdb2123c9cbaaaee
--     DEPOIS 0758c950ef7cbb11d56eb94342b5d21d
--   public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)
--     ANTES  ecd24d9a56e543d4a9588cf68c3c248a
--     DEPOIS 52dea1d74aefeb293904fb22782ed541
--   public.salvar_grade_revenda_inicial(uuid,jsonb,integer)
--     ANTES  6aa7dcfb2bf754e404f4b0233c55bbb7
--     DEPOIS b0e134aa6f0081abd0a0053267669d97
--   public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)
--     ANTES  c62fcd83a40dbb270cb23e7d50ce875e
--     DEPOIS 16e639b95b1c66c3d6120a4b951c0256
--   public._grade_comprado_foto_card(uuid)   NOVA f7af90656d38a82c34c4bbd13edebf6f
--   public._grade_comprado_estado_card(uuid)   NOVA 04929fd020a551c9c232596734d2f885
--   public._grade_comprado_travar_card(uuid)   NOVA e091c270bb729a698c24cde9974e579f
--   public._grade_comprado_card_para_produto(uuid,jsonb,text,boolean)   NOVA 7fa5019d199f99eebf0016539469293e
--   public._grade_comprado_exige_linhas(jsonb)   NOVA 7e6b8030af6b99ffd0115986fa75cf71
--   public._grade_comprado_origem_trava()   NOVA 7748bb5daf59ccb436343ea647b7004a
--   gatilho trg_aac_e2_origem_oc ON public.modelos -> public._grade_comprado_origem_trava()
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
      ('public._grade_comprado_produto_para_card(text,uuid,text)', 'fd1b674f89ded2afbb654f0dae6990ce')) AS t(sig, md5) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9973_dep: % com md5 inesperado (%) - aplique antes a 999710', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public._e1_grade_gravar(uuid,jsonb,jsonb,text)') IS NULL OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'e2g9973_dep: gravacao unica da grade ou registro de auditoria ausente' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public._salvar_grade_revenda_core(uuid,jsonb,integer)', '5b28bacde0a2b66db319627430892206', 'fd9fc52896cc4fec8072371a8edd7193'),
      ('public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)', '75c452b668becb51a3e873c831ac8478', '7c3c0fbc506952e1f338806a6eef1c8f'),
      ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', 'bfdc37242949bbdfe027edadad6bede9', 'a2770de6fd9b977e923df8ee86d8c52d'),
      ('public._aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)', '8cf90aad9010a88fc10cdd60d10c221c', '3b665f6b4fe47366cf785a119106541d'),
      ('public.salvar_grade_revenda(uuid,jsonb,integer)', '2172a08c7047499bee90e50db9a7bb9b', '14c47d17a808c6799e966a2f8690430f'),
      ('public.exportar_salvar_grades(jsonb)', '164a69f858507805bdb2123c9cbaaaee', '0758c950ef7cbb11d56eb94342b5d21d'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', 'ecd24d9a56e543d4a9588cf68c3c248a', '52dea1d74aefeb293904fb22782ed541'),
      ('public.salvar_grade_revenda_inicial(uuid,jsonb,integer)', '6aa7dcfb2bf754e404f4b0233c55bbb7', 'b0e134aa6f0081abd0a0053267669d97'),
      ('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'c62fcd83a40dbb270cb23e7d50ce875e', '16e639b95b1c66c3d6120a4b951c0256')) AS t(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS NULL OR v NOT IN (f.antes, f.depois) THEN
      RAISE EXCEPTION 'e2g9973_fn: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_foto_card(uuid)', 'f7af90656d38a82c34c4bbd13edebf6f'),
      ('public._grade_comprado_estado_card(uuid)', '04929fd020a551c9c232596734d2f885'),
      ('public._grade_comprado_travar_card(uuid)', 'e091c270bb729a698c24cde9974e579f'),
      ('public._grade_comprado_card_para_produto(uuid,jsonb,text,boolean)', '7fa5019d199f99eebf0016539469293e'),
      ('public._grade_comprado_exige_linhas(jsonb)', '7e6b8030af6b99ffd0115986fa75cf71'),
      ('public._grade_comprado_origem_trava()', '7748bb5daf59ccb436343ea647b7004a')) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION 'e2g9973_nova: % ja existe com texto inesperado (md5 %)', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- gatilho trg_aac_e2_origem_oc: se ja existe, tem de ser o desta migration (a mesma funcao); de outra frente, para
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.modelos') AND t.tgname = 'trg_aac_e2_origem_oc' AND NOT t.tgisinternal) AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.modelos') AND t.tgname = 'trg_aac_e2_origem_oc' AND NOT t.tgisinternal AND t.tgfoid = to_regprocedure('public._grade_comprado_origem_trava()') AND t.tgenabled = 'O' AND t.tgtype = 19 AND pg_get_triggerdef(t.oid) ~ 'BEFORE UPDATE OF origem ON .*modelos FOR EACH ROW WHEN') THEN
    RAISE EXCEPTION 'e2g9973_gat: o gatilho trg_aac_e2_origem_oc ja existe com outra definicao - outra frente mexeu' USING ERRCODE = 'P0001';
  END IF;
  -- a ACL das funcoes redefinidas (wrappers com EXECUTE para authenticated; nucleos sem) tem de sair igual: foto de antes
  PERFORM set_config('e2g9973.acl', coalesce((SELECT string_agg(x.sig || '=' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(x.sig)), ''), E'\n' ORDER BY x.sig)
         FROM (VALUES
      ('public._salvar_grade_revenda_core(uuid,jsonb,integer)'),
      ('public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)'),
      ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)'),
      ('public._aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)'),
      ('public.salvar_grade_revenda(uuid,jsonb,integer)'),
      ('public.exportar_salvar_grades(jsonb)'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)'),
      ('public.salvar_grade_revenda_inicial(uuid,jsonb,integer)'),
      ('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)')) AS x(sig)), ''), true);
END
$guarda$;

CREATE OR REPLACE FUNCTION public._grade_comprado_foto_card(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- retrato da grade do card ANTES da gravacao ({numero da cor: grade por tamanho}); NULO quando o card nao e comprado (revenda ou importado): quem chama usa o nulo para nao fazer nada
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.origem IN ('revenda', 'importado')) THEN
    RETURN NULL;
  END IF;
  RETURN coalesce((SELECT jsonb_object_agg(mg.variante_numero::text, mg.grades) FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo_id), '{}'::jsonb);
END
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_estado_card(_modelo_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_fam text;
  v_prod uuid;
BEGIN
  -- quem manda na grade do card comprado: 'livre' | 'oc' | 'real'; NULO sem produto ligado ao card
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF v_prod IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN public._grade_comprado_dono(v_fam, v_prod) ->> 'estado';
END
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_travar_card(_modelo_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_fam text;
  v_prod uuid;
  v_fam2 text;
  v_prod2 uuid;
  v_tenant uuid;
  r record;
BEGIN
  -- a trava unica (card, CAD, card, produto) de um card comprado DA LOJA de quem chama, ou de qualquer loja para quem administra todas; card interno, de outra loja (para os demais) ou inexistente: nao faz nada (quem chama ja recusa pelo seu proprio caminho)
  SELECT m.tenant_id INTO v_tenant FROM public.modelos m WHERE m.id = _modelo_id AND m.origem IN ('revenda', 'importado');
  IF v_tenant IS NULL OR NOT (auth.uid() IS NULL OR v_tenant = public.get_user_tenant_id() OR public.is_super_admin()) THEN
    RETURN;
  END IF;
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF auth.uid() IS NOT NULL AND v_tenant <> public.get_user_tenant_id() THEN
    -- quem administra todas, em card de outra loja: a trava comum recusa por posse da loja; as mesmas 4 travas, na mesma ordem, saem daqui
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
    FOR r IN SELECT c.id FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id LOOP
      PERFORM pg_advisory_xact_lock(hashtext(r.id::text));
    END LOOP;
    PERFORM 1 FROM public.modelos m WHERE m.id = _modelo_id FOR UPDATE;
    IF v_prod IS NOT NULL AND v_fam = 'pa' THEN
      PERFORM 1 FROM public.produtos_acabados p WHERE p.id = v_prod FOR UPDATE;
    ELSIF v_prod IS NOT NULL THEN
      PERFORM 1 FROM public.produtos_importados p WHERE p.id = v_prod FOR UPDATE;
    END IF;
  ELSE
    PERFORM public._grade_comprado_travar(ARRAY[_modelo_id], v_fam, ARRAY[v_prod]);
  END IF;
  -- depois da trava, o produto do card e lido de novo: se trocou no meio, outra pessoa mexeu
  SELECT f.familia, f.produto_id INTO v_fam2, v_prod2 FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF (v_fam2, v_prod2) IS DISTINCT FROM (v_fam, v_prod) THEN
    RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
  END IF;
END
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_card_para_produto(_modelo_id uuid, _antes jsonb, _motivo text, _explosao boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_fam text;
  v_prod uuid;
  v_tenant uuid;
  v_grupo uuid;
  v_prop jsonb;
  v_qtd0 integer;
  v_qtd1 integer;
  v_agora jsonb;
  v_mud jsonb;
  v_diff jsonb;
  v_cores text;
  v_sil text;
  v_tab text;
  r record;
BEGIN
  -- espelha no PRODUTO a grade que o Salvar do card acabou de gravar (so as cores cuja linha mudou neste Salvar: antes x agora). Quem chama ja travou card e produto e guardou o retrato de antes
  -- ({numero da cor: grade}). Card sem produto, ou nada mudou: devolve sem gravar. Com pedido encomendado (a OC manda) ou recebimento (existe a grade real) recusa; a proporcao do produto vale so para a linha que mudou.
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF v_prod IS NULL THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  SELECT coalesce(jsonb_object_agg(mg.variante_numero::text, mg.grades), '{}'::jsonb) INTO v_agora FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo_id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('variante_numero', x.vn, 'grades', x.g1) ORDER BY x.vn), '[]'::jsonb) INTO v_mud
    FROM (SELECT k::integer AS vn, public._grade_comprado_canon(v_agora -> k) AS g1, public._grade_comprado_canon(coalesce(_antes, '{}'::jsonb) -> k) AS g0
            FROM (SELECT jsonb_object_keys(coalesce(_antes, '{}'::jsonb) || v_agora) AS k) u) x
   WHERE x.g1 IS DISTINCT FROM x.g0;
  IF v_mud = '[]'::jsonb THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  PERFORM public._grade_comprado_exige_livre(v_fam, v_prod);
  IF v_fam = 'pa' THEN
    SELECT p.tenant_id, p.grupo_id, p.grade_proporcao, p.qtd_total INTO v_tenant, v_grupo, v_prop, v_qtd0 FROM public.produtos_acabados p WHERE p.id = v_prod;
    v_tab := 'produtos_acabados';
  ELSE
    SELECT p.tenant_id, p.grupo_id, p.grade_proporcao, p.qtd_total INTO v_tenant, v_grupo, v_prop, v_qtd0 FROM public.produtos_importados p WHERE p.id = v_prod;
    v_tab := 'produtos_importados';
  END IF;
  -- linha com peca numa cor que o produto nao tem: recusa (nada se perde em silencio)
  FOR r IN SELECT (e ->> 'variante_numero')::integer AS vn FROM jsonb_array_elements(v_mud) e WHERE public._grade_comprado_canon(e -> 'grades') <> '{}'::jsonb ORDER BY 1 LOOP
    IF NOT EXISTS (SELECT 1 FROM public.produto_acabado_variantes pv WHERE v_fam = 'pa' AND pv.produto_acabado_id = v_prod AND pv.ordem = r.vn)
       AND NOT EXISTS (SELECT 1 FROM public.produto_importado_variantes pv WHERE v_fam = 'pi' AND pv.produto_importado_id = v_prod AND pv.ordem = r.vn) THEN
      RAISE EXCEPTION 'grade_cor_sem_variante: v%', r.vn USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  PERFORM public._grade_comprado_confere(v_grupo, v_prop, v_mud);
  -- a quantidade de cada cor que mudou = soma da linha de agora (linha que sumiu ou zerou = 0); peso, cor e distribuicao ficam como estao
  FOR r IN SELECT (e ->> 'variante_numero')::integer AS vn,
                  coalesce((SELECT sum((g.value #>> '{}')::numeric) FROM jsonb_each(public._grade_comprado_canon(e -> 'grades')) g), 0)::integer AS q
             FROM jsonb_array_elements(v_mud) e LOOP
    IF v_fam = 'pa' THEN
      UPDATE public.produto_acabado_variantes SET qtd = r.q WHERE produto_acabado_id = v_prod AND ordem = r.vn AND qtd IS DISTINCT FROM r.q;
    ELSE
      UPDATE public.produto_importado_variantes SET qtd = r.q WHERE produto_importado_id = v_prod AND ordem = r.vn AND qtd IS DISTINCT FROM r.q;
    END IF;
  END LOOP;
  IF v_fam = 'pa' THEN
    SELECT coalesce(sum(pv.qtd), 0)::integer INTO v_qtd1 FROM public.produto_acabado_variantes pv WHERE pv.produto_acabado_id = v_prod;
  ELSE
    SELECT coalesce(sum(pv.qtd), 0)::integer INTO v_qtd1 FROM public.produto_importado_variantes pv WHERE pv.produto_importado_id = v_prod;
  END IF;
  -- UM so UPDATE do produto, sempre que alguma cor mudou (mesmo com o total igual, para o rev subir); o registro automatico dele fica calado so em volta, e o evento proprio abaixo leva o autor
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN v_tab ELSE v_sil || ',' || v_tab END, true);
  IF v_fam = 'pa' THEN
    UPDATE public.produtos_acabados SET qtd_total = v_qtd1, updated_at = now() WHERE id = v_prod;
    PERFORM set_config('app.audit_silencio', v_sil, true);
    PERFORM public._pa_recomputar_precos_modelo(v_prod);
  ELSE
    UPDATE public.produtos_importados SET qtd_total = v_qtd1, updated_at = now() WHERE id = v_prod;
    PERFORM set_config('app.audit_silencio', v_sil, true);
    PERFORM public._imp_recomputar_precos_modelo(v_prod);
  END IF;
  IF coalesce(_explosao, false) THEN
    PERFORM public._grade_comprado_explosao(_modelo_id);
  END IF;
  -- Auditoria: autor e hora pelo registro da casa; chaves 'Grade v<n> <tamanho>' (quantidade de grade nao e dado de custo) e a quantidade total
  v_diff := public._grade_comprado_diff(
    (SELECT coalesce(jsonb_object_agg(e.key, jsonb_build_object('g', e.value)), '{}'::jsonb) FROM jsonb_each(coalesce(_antes, '{}'::jsonb)) e),
    (SELECT coalesce(jsonb_object_agg(e.key, jsonb_build_object('g', e.value)), '{}'::jsonb) FROM jsonb_each(v_agora) e));
  IF v_qtd0 IS DISTINCT FROM v_qtd1 THEN
    v_diff := v_diff || jsonb_build_object('qtd_total', jsonb_build_object('de', v_qtd0, 'para', v_qtd1));
  END IF;
  -- nome das cores que mudaram, em texto; so cor e apelido da MESMA loja do produto
  SELECT string_agg('v' || d.vn || coalesce(' ' || n.nome, ''), '; ' ORDER BY d.vn) INTO v_cores
    FROM (SELECT DISTINCT (substring(k from '^Grade v([0-9]+) '))::integer AS vn FROM jsonb_object_keys(v_diff) k WHERE k ~ '^Grade v[0-9]+ ') d
    LEFT JOIN LATERAL (
      SELECT nullif(concat_ws('/', c.nome, ap.nome), '') AS nome
        FROM (SELECT pv.cor_id, pv.cor_apelido_id FROM public.produto_acabado_variantes pv WHERE v_fam = 'pa' AND pv.produto_acabado_id = v_prod AND pv.ordem = d.vn
              UNION ALL
              SELECT pv.cor_id, pv.cor_apelido_id FROM public.produto_importado_variantes pv WHERE v_fam = 'pi' AND pv.produto_importado_id = v_prod AND pv.ordem = d.vn) q
        LEFT JOIN public.cores c ON c.id = q.cor_id AND c.tenant_id = v_tenant
        LEFT JOIN public.cores_apelido ap ON ap.id = q.cor_apelido_id AND ap.tenant_id = v_tenant) n ON true;
  IF v_cores IS NOT NULL THEN
    v_diff := v_diff || jsonb_build_object('Cores', jsonb_build_object('para', v_cores));
  END IF;
  PERFORM public._audit_acao('editou', CASE WHEN v_fam = 'pa' THEN 'Produto Acabado' ELSE 'Produto Importado' END, v_tab, v_prod, v_tenant,
                             coalesce(nullif(btrim(_motivo), ''), 'Grade espelhada do card'), v_diff);
  RETURN jsonb_build_object('mudou', true);
END
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_exige_linhas(_linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- recusa (antes de qualquer gravacao) a lista de linhas de grade com alguma linha cujo variante_numero nao seja um inteiro puro de 1 a 9 digitos (nulo, texto com espaco ou sinal, decimal, linha que nao e objeto); lista ausente ou vazia passa
  IF jsonb_typeof(_linhas) = 'array' AND EXISTS (SELECT 1 FROM jsonb_array_elements(_linhas) AS x(value) WHERE coalesce(x.value ->> 'variante_numero', '') !~ '^[0-9]{1,9}$') THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: cada linha precisa de variante_numero inteiro' USING ERRCODE = 'P0001';
  END IF;
END
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_origem_trava()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_estado text;
BEGIN
  -- gatilho BEFORE UPDATE OF origem em modelos: card cujo produto ligado tem pedido (OC) ou recebimento nao troca de origem, por nenhum caminho. SEM trava aqui dentro (a linha de modelos ja esta travada
  -- por quem grava; pegar outra trava agora inverteria a ordem unica). Sem produto ligado ou com o produto livre: passa.
  IF OLD.origem IS DISTINCT FROM NEW.origem THEN
    v_estado := public._grade_comprado_estado_card(NEW.id);
    IF v_estado IS NOT NULL AND v_estado <> 'livre' THEN
      RAISE EXCEPTION 'origem_com_oc' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION public._salvar_grade_revenda_core(_modelo_id uuid, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_user uuid := auth.uid();
  v_gr_linhas jsonb;  -- [E1 T2] linhas da grade que vao a _e1_grade_gravar
  -- F5-3 Task 3: estado ANTERIOR da grade (variante_numero -> tamanho -> qtd) para o evento "Grade (revenda)"
  v_aud_antes jsonb; v_aud_ok boolean := false; v_aud_diff jsonb;
  v_e2_antes jsonb;  -- [e2 grade] retrato da grade do card de ANTES
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  -- trava otimista (molde salvar_modelo_bom / spec 2026-08-03)
  if _rev_base is not null then
    declare v_rev int;
    begin
      select rev into v_rev from public.modelos
        where id = _modelo_id and (tenant_id = public.get_user_tenant_id() or public.is_super_admin())
        for update;
      if v_rev is distinct from _rev_base then
        raise exception 'conflito_versao: o registro foi salvo por outra pessoa'
          using errcode = 'P0409';
      end if;
    end;
  end if;

  SELECT tenant_id, origem INTO v_tenant, v_origem FROM public.modelos WHERE id = _modelo_id;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Modelo não encontrado';
  END IF;

  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este modelo';
  END IF;

  IF v_origem IS DISTINCT FROM 'revenda' THEN
    RAISE EXCEPTION 'Este modelo não é de Revenda (Produto Acabado) — grade cor×tamanho não se aplica.' USING ERRCODE='P0001';
  END IF;

  -- [e2 grade] ordem unica de travas de um card comprado (card, CAD, card, produto) e retrato da grade de ANTES; card interno: nulo e nada muda
  PERFORM public._grade_comprado_travar_card(_modelo_id);
  v_e2_antes := public._grade_comprado_foto_card(_modelo_id);
  -- [e2 grade] card comprado: variante_numero fora de ^[0-9]{1,9}$ (o ::integer do gravador aceitaria ' 2' e '+2') recusa antes de gravar; card interno nao passa por aqui
  IF v_e2_antes IS NOT NULL THEN
    PERFORM public._grade_comprado_exige_linhas(_grades);
  END IF;

  -- [fechamento Task 8] custo fechado trava a grade da revenda (entra na composicao do custo via insumo-por-tamanho).
  -- Recusa escrita de usuario (auth.uid()); o aplicador de custo (GUC app.custo_sistema='on') passa (permite_sistema=true).
  PERFORM public._custo_fechado_barra(_modelo_id, true);

  -- F5-3 Task 3: fotografa a grade ANTES do delete-and-reinsert. Falha na captura = sem evento.
  BEGIN
    SELECT COALESCE(jsonb_object_agg(variante_numero::text, grades), '{}'::jsonb)
      INTO v_aud_antes FROM public.modelo_grades WHERE modelo_id = _modelo_id;
    v_aud_ok := true;
  EXCEPTION WHEN OTHERS THEN
    v_aud_ok := false;
  END;

  -- [E1 T2] a grade do comprado = a gravacao UNICA (so a diferenca; total = soma; Programada preservada). Revenda = modo TAMANHOS, 'recusa': linha MUDADA que nao fecha
  -- da P0001 grade_nao_fecha. Sem conta unica nem 'fora da proporcao' aqui (so card interno; a chave 'UN' do acessorio nao tem proporcao) e sem captura da Programada.
  -- `_grades` ausente/nao-lista = lista vazia (como o DELETE + loop de antes: a grade some).
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'variante_numero', (x.value ->> 'variante_numero')::integer,
           'grade_total', x.value -> 'grade_total',
           'grades', CASE WHEN jsonb_typeof(x.value -> 'grades') = 'object' THEN x.value -> 'grades' ELSE '{}'::jsonb END)
         ORDER BY x.ord), '[]'::jsonb)
    INTO v_gr_linhas
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_grades) = 'array' THEN _grades ELSE '[]'::jsonb END) WITH ORDINALITY AS x(value, ord);
  PERFORM public._e1_grade_gravar(_modelo_id, v_gr_linhas, NULL, 'recusa');
  -- [e2 grade] card comprado: o produto acompanha a grade que acabou de ser gravada (so as cores que mudaram neste Salvar; recusa com pedido ou recebimento)
  IF v_e2_antes IS NOT NULL THEN
    PERFORM public._grade_comprado_card_para_produto(_modelo_id, v_e2_antes, 'Grade espelhada do card');
  END IF;
  -- F5-3 Task 3: 1 evento "Grade (revenda)": diff por (variante, tamanho). Ausente = 0. Protegido: nunca derruba o Salvar.
  BEGIN
    IF v_aud_ok THEN
      WITH antes AS (SELECT COALESCE(v_aud_antes, '{}'::jsonb) m),
           depois AS (SELECT COALESCE(jsonb_object_agg(variante_numero::text, grades), '{}'::jsonb) m
                      FROM public.modelo_grades WHERE modelo_id = _modelo_id),
           vns AS (SELECT DISTINCT k vn FROM antes a, depois d, jsonb_object_keys(a.m || d.m) k),
           pares AS (
             SELECT vn, tam FROM vns
             CROSS JOIN LATERAL (
               SELECT DISTINCT kk tam FROM (
                 SELECT jsonb_object_keys(COALESCE((SELECT m->vn FROM antes), '{}'::jsonb)) kk
                 UNION SELECT jsonb_object_keys(COALESCE((SELECT m->vn FROM depois), '{}'::jsonb))
               ) t
             ) tt)
      SELECT jsonb_object_agg(
               'v' || vn || ' ' || CASE WHEN position('|' in tam) > 0 THEN split_part(tam,'|',2) ELSE tam END,
               jsonb_build_object(
                 'de',   COALESCE(NULLIF((SELECT m->vn->>tam FROM antes), '')::numeric, 0),
                 'para', COALESCE(NULLIF((SELECT m->vn->>tam FROM depois), '')::numeric, 0)))
        INTO v_aud_diff FROM pares
       WHERE COALESCE(NULLIF((SELECT m->vn->>tam FROM antes), '')::numeric, 0)
         IS DISTINCT FROM COALESCE(NULLIF((SELECT m->vn->>tam FROM depois), '')::numeric, 0);
      PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Grade (revenda)', 'modelo_grades', v_aud_diff);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o Salvar
  END;
END
$function$;

CREATE OR REPLACE FUNCTION public._salvar_modelo_bom_core(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_user uuid := auth.uid();
  t jsonb;
  a jsonb;
  v_new_tid uuid;
  v_variante uuid;
  v_oc_link jsonb;
  v_idx int;
  v_gr_linhas jsonb;  -- [E1 T2] linhas da grade que vao a _e1_grade_gravar
  -- F5-3 Task 2: estado ANTERIOR por secao (capturado antes do delete-and-reinsert)
  v_aud_tec_antes jsonb;
  v_aud_avi_antes jsonb;
  v_aud_gr_antes jsonb;
  v_aud_diff jsonb;
  v_consumo_antes jsonb; v_loss_antes jsonb;  -- [Task 3] consumo/loss do BOM por numero|tipo ANTES do delete (preserva se o payload nao traz)
  v_consumo numeric; v_loss numeric;
  v_e2_antes jsonb;  -- [e2 grade] retrato da grade do card de ANTES (card comprado)
BEGIN
  -- trava otimista (spec 2026-08-03)
  if _rev_base is not null then
    declare v_rev int;
    begin
      select rev into v_rev from public.modelos
        where id = _modelo_id and (tenant_id = public.get_user_tenant_id() or public.is_super_admin())
        for update;
      if v_rev is distinct from _rev_base then
        raise exception 'conflito_versao: o registro foi salvo por outra pessoa'
          using errcode = 'P0409';
      end if;
    end;
  end if;

  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT tenant_id INTO v_tenant FROM public.modelos WHERE id = _modelo_id;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Modelo não encontrado';
  END IF;

  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este modelo';
  END IF;

  -- [e2 grade] ordem unica de travas de um card comprado (card, CAD, card, produto) e retrato da grade de ANTES; card interno: nulo e nada muda
  PERFORM public._grade_comprado_travar_card(_modelo_id);
  v_e2_antes := public._grade_comprado_foto_card(_modelo_id);
  -- [e2 grade] card comprado: variante_numero fora de ^[0-9]{1,9}$ (o ::integer do gravador aceitaria ' 2' e '+2') recusa antes de gravar; card interno nao passa por aqui
  IF v_e2_antes IS NOT NULL THEN
    PERFORM public._grade_comprado_exige_linhas(_grades);
  END IF;

  -- [fechamento Task 3] custo fechado trava a composicao do custo (RPC de ficha, DEFINER - a trava mora DENTRO).
  -- Permite o aplicador de custo (GUC app.custo_sistema='on'); recusa escrita de usuario (auth.uid()) com custo fechado.
  PERFORM public._custo_fechado_barra(_modelo_id, true);

  -- [NOVO] Isolamento dos IDs aninhados: todos devem pertencer ao tenant do modelo.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    WHERE (tt->>'artigo_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.artigos x WHERE x.id=(tt->>'artigo_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Artigo de outra loja no BOM' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'variantes')='array' THEN tt->'variantes' ELSE '[]'::jsonb END) vv
    WHERE jsonb_typeof(vv) <> 'null' AND (vv#>>'{}') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id=(vv#>>'{}')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Variante de tecido de outra loja no BOM' USING ERRCODE='42501'; END IF;

  -- [casar variantes MULTI] cada elemento de 'complementas' agora é um ARRAY de
  -- uuids (variantes do Tecido 1 casadas com aquele slot). TODOS devem pertencer
  -- ao tenant do modelo — mesmo contrato dos demais ids aninhados. Um nível a
  -- mais de jsonb_array_elements: cc (o slot) é um array -> itera ce (cada uuid).
  -- cc não-array vira '[]' -> não itera (seguro; cobre payload legado escalar).
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'complementas')='array' THEN tt->'complementas' ELSE '[]'::jsonb END) cc
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(cc)='array' THEN cc ELSE '[]'::jsonb END) ce
    WHERE jsonb_typeof(ce) <> 'null' AND (ce#>>'{}') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id=(ce#>>'{}')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Variante complementar de outra loja no BOM' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'oc_links')='array' THEN tt->'oc_links' ELSE '[]'::jsonb END) ol
    WHERE (ol->>'variante_tecido_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id=(ol->>'variante_tecido_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Variante do vínculo de OC de outra loja no BOM' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'oc_links')='array' THEN tt->'oc_links' ELSE '[]'::jsonb END) ol
    WHERE (ol->>'oc_tecido_item_id') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.ocs_tecido_itens it
        JOIN public.ocs_tecido oc ON oc.id = it.oc_tecido_id
        WHERE it.id=(ol->>'oc_tecido_item_id')::uuid AND oc.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Item de OC de outra loja no vínculo do BOM' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_aviamentos)='array' THEN _aviamentos ELSE '[]'::jsonb END) aa
    WHERE (aa->>'aviamento_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.aviamentos x WHERE x.id=(aa->>'aviamento_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Aviamento de outra loja no BOM' USING ERRCODE='42501'; END IF;

  -- Variante de aviamento (opcional): tem de pertencer ao tenant E ao aviamento da MESMA linha.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_aviamentos)='array' THEN _aviamentos ELSE '[]'::jsonb END) aa
    WHERE (aa->>'variante_aviamento_id') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.variantes_aviamento va
        WHERE va.id = (aa->>'variante_aviamento_id')::uuid
          AND va.tenant_id = v_tenant
          AND va.aviamento_id = (aa->>'aviamento_id')::uuid)
  ) THEN RAISE EXCEPTION 'Variante de aviamento inválida (não pertence ao aviamento/loja) no BOM' USING ERRCODE='42501'; END IF;
  -- [/NOVO]

  -- F5-3 Task 2: fotografa o estado ANTERIOR das 3 secoes antes dos DELETE.
  SELECT jsonb_object_agg(numero::text||'|'||tipo,
                          jsonb_build_object('artigo', artigo_id::text, 'consumo', consumo, 'loss', loss_percent))
    INTO v_aud_tec_antes FROM public.modelo_tecidos WHERE modelo_id = _modelo_id;
  SELECT jsonb_object_agg(aviamento_id::text, consumo)
    INTO v_aud_avi_antes FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id;
  SELECT jsonb_object_agg(variante_numero::text, grades)
    INTO v_aud_gr_antes FROM public.modelo_grades WHERE modelo_id = _modelo_id;

  -- [Consumo CAD zerado - Task 3] consumo/loss ANTERIORES por numero|tipo: payload SEM consumo (chave ausente/nula) PRESERVA
  -- o que o BOM ja tinha (nunca grava 0 por falta de dado). Capturado ANTES do delete, como o v_aud_tec_antes.
  SELECT coalesce(jsonb_object_agg(numero::text||'|'||tipo, consumo), '{}'::jsonb),
         coalesce(jsonb_object_agg(numero::text||'|'||tipo, loss_percent), '{}'::jsonb)
    INTO v_consumo_antes, v_loss_antes FROM public.modelo_tecidos WHERE modelo_id = _modelo_id;

  -- [BLINDAGEM 1] snapshot do ESTADO ANTERIOR do BOM (antes de qualquer delete)
  PERFORM public._modelo_bom_snapshot(_modelo_id, 'dev_bom');

  DELETE FROM public.modelo_tecido_variantes
    WHERE modelo_tecido_id IN (SELECT id FROM public.modelo_tecidos WHERE modelo_id = _modelo_id);
  DELETE FROM public.modelo_tecido_oc_links WHERE modelo_id = _modelo_id;
  DELETE FROM public.modelo_tecidos WHERE modelo_id = _modelo_id;
  DELETE FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id;
  -- [E1 T2] a grade (modelo_grades) NAO e mais apagada aqui: a gravacao unica (_e1_grade_gravar, mais abaixo) escreve so a diferenca e preserva/captura a Programada.

  IF jsonb_typeof(_tecidos) = 'array' THEN
    FOR t IN SELECT value FROM jsonb_array_elements(COALESCE(_tecidos, '[]'::jsonb)) LOOP
      IF (t->>'artigo_id') IS NULL THEN CONTINUE; END IF;

      -- consumo/loss: valor do payload MANDA (inclusive 0 explicito); chave ausente/nula PRESERVA o anterior (ou 0 se nao havia)
      IF t ? 'consumo' AND (t->>'consumo') IS NOT NULL THEN
        v_consumo := COALESCE((t->>'consumo')::numeric, 0);
      ELSE
        v_consumo := COALESCE((v_consumo_antes ->> ((t->>'numero')||'|'||(t->>'tipo')))::numeric, 0);
      END IF;
      IF t ? 'loss_percent' AND (t->>'loss_percent') IS NOT NULL THEN
        v_loss := COALESCE((t->>'loss_percent')::numeric, 0);
      ELSE
        v_loss := COALESCE((v_loss_antes ->> ((t->>'numero')||'|'||(t->>'tipo')))::numeric, 0);
      END IF;

      INSERT INTO public.modelo_tecidos
        (modelo_id, artigo_id, numero, tipo, consumo, loss_percent, custo_previsto)
      VALUES
        (_modelo_id,
         (t->>'artigo_id')::uuid,
         (t->>'numero')::int,
         t->>'tipo',
         v_consumo,
         v_loss,
         COALESCE((t->>'custo_previsto')::numeric, 0))
      RETURNING id INTO v_new_tid;

      IF jsonb_typeof(t->'variantes') = 'array' THEN
        v_idx := 0;
        FOR v_variante IN
          SELECT CASE WHEN value::text = 'null' OR value IS NULL THEN NULL ELSE (value#>>'{}')::uuid END
          FROM jsonb_array_elements(t->'variantes')
        LOOP
          v_idx := v_idx + 1;
          IF v_variante IS NOT NULL THEN
            INSERT INTO public.modelo_tecido_variantes
              (modelo_tecido_id, variante_tecido_id, ordem, multiplicador, complementa_variante_ids)
            VALUES (v_new_tid, v_variante, v_idx,
              COALESCE(NULLIF(t->'multiplicadores'->>(v_idx-1), '')::numeric, 1),
              CASE WHEN jsonb_typeof(t->'complementas'->(v_idx-1))='array'
                THEN NULLIF(ARRAY(SELECT (e#>>'{}')::uuid
                             FROM jsonb_array_elements(t->'complementas'->(v_idx-1)) e
                             WHERE jsonb_typeof(e)<>'null' AND (e#>>'{}') IS NOT NULL),
                            '{}'::uuid[])
                ELSE NULL END);
          END IF;
        END LOOP;
      END IF;

      IF jsonb_typeof(t->'oc_links') = 'array' THEN
        FOR v_oc_link IN SELECT value FROM jsonb_array_elements(t->'oc_links') LOOP
          IF (v_oc_link->>'oc_tecido_item_id') IS NULL
             OR (v_oc_link->>'variante_tecido_id') IS NULL THEN
            CONTINUE;
          END IF;
          INSERT INTO public.modelo_tecido_oc_links
            (modelo_id, tipo, numero, ordem, variante_tecido_id, oc_tecido_item_id, quantidade_m, prioridade)
          VALUES
            (_modelo_id,
             t->>'tipo',
             (t->>'numero')::int,
             (v_oc_link->>'ordem')::int,
             (v_oc_link->>'variante_tecido_id')::uuid,
             (v_oc_link->>'oc_tecido_item_id')::uuid,
             COALESCE((v_oc_link->>'quantidade_m')::numeric, 0),
             COALESCE((v_oc_link->>'prioridade')::int, 1))
          ON CONFLICT (modelo_id, tipo, numero, ordem, oc_tecido_item_id)
          DO UPDATE SET
            quantidade_m = EXCLUDED.quantidade_m,
            prioridade = EXCLUDED.prioridade,
            variante_tecido_id = EXCLUDED.variante_tecido_id;
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  IF jsonb_typeof(_aviamentos) = 'array' THEN
    v_idx := 0;
    FOR a IN SELECT value FROM jsonb_array_elements(COALESCE(_aviamentos, '[]'::jsonb)) LOOP
      IF (a->>'aviamento_id') IS NULL THEN CONTINUE; END IF;
      v_idx := v_idx + 1;
      INSERT INTO public.modelo_aviamentos
        (modelo_id, aviamento_id, numero, consumo, loss_percent, custo_previsto, variante_aviamento_id)
      VALUES
        (_modelo_id,
         (a->>'aviamento_id')::uuid,
         COALESCE((a->>'numero')::int, v_idx),
         COALESCE((a->>'consumo')::numeric, 0),
         COALESCE((a->>'loss_percent')::numeric, 0),
         COALESCE((a->>'custo_previsto')::numeric, 0),
         NULLIF(a->>'variante_aviamento_id','')::uuid);
    END LOOP;
  END IF;

  -- [E1 T2] grade do card = UMA gravacao so (_e1_grade_gravar): total = soma dos tamanhos, Programada preservada por variante (e capturada), so a diferenca e
  -- escrita (conjunto igual = nenhuma DML). Planejamento = modo TAMANHOS, 'recusa': linha MUDADA que nao fecha da P0001 grade_nao_fecha; a legada intocada passa.
  -- `_grades` ausente/nao-lista = lista vazia (como o DELETE + loop de antes: a grade do card some).
  -- [E1 delta da sobra, 16/dez] a linha leva `confirma_sobra` do payload (true = a sobra pela proporcao foi confirmada nesta chamada; so a gravacao unica decide e grava quem/quando); `copia_de` NUNCA passa daqui.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'variante_numero', (x.value ->> 'variante_numero')::integer,
           'grade_total', x.value -> 'grade_total',
           'grades', CASE WHEN jsonb_typeof(x.value -> 'grades') = 'object' THEN x.value -> 'grades' ELSE '{}'::jsonb END,
           'confirma_sobra', x.value -> 'confirma_sobra')
         ORDER BY x.ord), '[]'::jsonb)
    INTO v_gr_linhas
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_grades) = 'array' THEN _grades ELSE '[]'::jsonb END) WITH ORDINALITY AS x(value, ord);
  PERFORM public._e1_grade_gravar(_modelo_id, v_gr_linhas, NULL, 'recusa');
  -- [e2 grade] card comprado: o produto acompanha a grade que acabou de ser gravada (so as cores que mudaram neste Salvar; recusa com pedido ou recebimento)
  IF v_e2_antes IS NOT NULL THEN
    PERFORM public._grade_comprado_card_para_produto(_modelo_id, v_e2_antes, 'Grade espelhada do card');
  END IF;

  -- F5-3 Task 2: monta o DIFF RESUMIDO por secao e grava 1 evento por secao (so se mudou).
  -- Protegido: a montagem NUNCA pode derrubar o Salvar (o helper ja engole, mas o diff tambem).
  BEGIN
    -- Tecidos: por (numero,tipo) -> artigo (nome)/consumo/loss
    WITH antes AS (SELECT COALESCE(v_aud_tec_antes, '{}'::jsonb) m),
         depois AS (
           SELECT COALESCE(jsonb_object_agg(numero::text||'|'||tipo,
                     jsonb_build_object('artigo', artigo_id::text, 'consumo', consumo, 'loss', loss_percent)), '{}'::jsonb) m
           FROM public.modelo_tecidos WHERE modelo_id = _modelo_id),
         chaves AS (SELECT DISTINCT k FROM antes a, depois d, jsonb_object_keys(a.m || d.m) k),
         linhas AS (
           SELECT
             CASE lower(split_part(k,'|',2)) WHEN 'tecido' THEN 'Tecido' WHEN 'forro' THEN 'Forro'
                  WHEN 'entretela' THEN 'Entretela' ELSE initcap(split_part(k,'|',2)) END || ' ' || split_part(k,'|',1) AS rot,
             (SELECT m->k FROM antes) ja, (SELECT m->k FROM depois) jd
           FROM chaves)
    SELECT jsonb_strip_nulls(jsonb_object_agg(kk, vv)) INTO v_aud_diff FROM (
      SELECT rot||' · artigo' kk,
             jsonb_build_object('de', (SELECT nome FROM public.artigos WHERE id = (ja->>'artigo')::uuid),
                                'para', (SELECT nome FROM public.artigos WHERE id = (jd->>'artigo')::uuid)) vv
        FROM linhas WHERE (ja->>'artigo') IS DISTINCT FROM (jd->>'artigo')
      UNION ALL
      SELECT rot||' · consumo' kk, jsonb_build_object('de', (ja->>'consumo')::numeric, 'para', (jd->>'consumo')::numeric) vv
        FROM linhas WHERE (ja->>'consumo') IS DISTINCT FROM (jd->>'consumo')
      UNION ALL
      SELECT rot||' · perda (%)' kk, jsonb_build_object('de', (ja->>'loss')::numeric, 'para', (jd->>'loss')::numeric) vv
        FROM linhas WHERE (ja->>'loss') IS DISTINCT FROM (jd->>'loss')
    ) s;
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Tecidos', 'modelo_tecidos', v_aud_diff);

    -- Aviamentos: por aviamento_id -> consumo
    WITH antes AS (SELECT COALESCE(v_aud_avi_antes, '{}'::jsonb) m),
         depois AS (SELECT COALESCE(jsonb_object_agg(aviamento_id::text, consumo), '{}'::jsonb) m
                    FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id),
         chaves AS (SELECT DISTINCT k FROM antes a, depois d, jsonb_object_keys(a.m || d.m) k)
    SELECT jsonb_strip_nulls(jsonb_object_agg(
             'Aviamento ' || COALESCE((SELECT codigo_nome FROM public.aviamentos WHERE id = k::uuid), left(k,8)) || ' · consumo',
             jsonb_build_object('de', (SELECT (m->k)::numeric FROM antes), 'para', (SELECT (m->k)::numeric FROM depois))))
      INTO v_aud_diff FROM chaves
     WHERE (SELECT m->>k FROM antes) IS DISTINCT FROM (SELECT m->>k FROM depois);
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Aviamentos', 'modelo_aviamentos', v_aud_diff);

    -- Grade: por variante_numero/tamanho -> quantidade
    WITH antes AS (SELECT COALESCE(v_aud_gr_antes, '{}'::jsonb) m),
         depois AS (SELECT COALESCE(jsonb_object_agg(variante_numero::text, grades), '{}'::jsonb) m
                    FROM public.modelo_grades WHERE modelo_id = _modelo_id),
         vns AS (SELECT DISTINCT k vn FROM antes a, depois d, jsonb_object_keys(a.m || d.m) k),
         pares AS (
           SELECT vn, tam FROM vns
           CROSS JOIN LATERAL (
             SELECT DISTINCT kk tam FROM (
               SELECT jsonb_object_keys(COALESCE((SELECT m->vn FROM antes), '{}'::jsonb)) kk
               UNION SELECT jsonb_object_keys(COALESCE((SELECT m->vn FROM depois), '{}'::jsonb))
             ) t
           ) tt)
    SELECT jsonb_strip_nulls(jsonb_object_agg(
             'Grade v' || vn || ' ' || CASE WHEN position('|' in tam) > 0 THEN split_part(tam,'|',2) ELSE tam END,
             jsonb_build_object(
               'de',   NULLIF((SELECT m->vn->>tam FROM antes), '')::numeric,
               'para', NULLIF((SELECT m->vn->>tam FROM depois), '')::numeric)))
      INTO v_aud_diff FROM pares
     WHERE NULLIF((SELECT m->vn->>tam FROM antes), '')::numeric
       IS DISTINCT FROM NULLIF((SELECT m->vn->>tam FROM depois), '')::numeric;
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Grade', 'modelo_grades', v_aud_diff);
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o Salvar
  END;

  -- [E1 T2, R5] o BOM que acabou de ser gravado liga o forro/Tecido 2 (casamento automatico pela cor base, so cores reais do T1) e re-deriva a copia do plano;
  -- a 2a derivacao (a 1a e a do fim de _e1_grade_gravar) nao escreve nada se nada mudou.
  PERFORM public._e1_card_ligar_forros(_modelo_id);
  PERFORM public._e1_plano_derivar(_modelo_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public._salvar_cad_completo_core(_modelo_id uuid, _tecidos jsonb, _grades jsonb, _aviamentos jsonb, _etiquetas jsonb, _proporcoes jsonb, _observacoes_molde text, _data_previsao_corte date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_user uuid := auth.uid();
  v_cad_id uuid;
  v_new_tid uuid;
  t jsonb;
  v jsonb;
  a jsonb;
  e jsonb;
  v_mg record;
  v_gr_linhas jsonb;  -- [E1 T2] linhas da grade que vao a _e1_grade_gravar
  v_cq_confirmado boolean := false;
  v_reais jsonb := '{}'::jsonb;
  v_key text;
  v_has_grades boolean := (jsonb_typeof(_grades) = 'array' AND jsonb_array_length(_grades) > 0);
  -- F5-3 Task 2: estado ANTERIOR dos campos editaveis do CAD (antes do delete-and-reinsert)
  v_aud_tf_antes jsonb;     -- tamanho_folha por numero|tipo
  v_aud_var_antes jsonb;    -- quantidade_folhas/metragem_planejada por numero|tipo|ordem
  v_aud_molde_antes text;
  v_aud_diff jsonb;
  -- [430000] chave _explosao_semente_vazia() (so a 450000 a liga, DEPOIS do site): LIGADA, este gravador NAO cria nem apaga conferencia ("a separar/a enviar"): devolve a que a Explosao conferiu, por par; par novo fica vazio (NULL). DESLIGADA: tudo como antes.
  v_vazia boolean := public._explosao_semente_vazia();
  v_cf_cortado boolean;                 -- o CAD ja foi enviado ao corte? (lido junto com a trava da linha do cad)
  v_cf_avi jsonb;                       -- foto do aviamento por grupo: {"<aviamento>|<variante>": [{"c": consumo, "q": a separar}, ...]}
  v_cf_etq jsonb;                       -- foto do insumo por par: {"<insumo>|<cor>": [{"c": consumo, "q": a enviar, "t": por tamanho}, ...]}
  v_cf_map jsonb;                       -- o que cada linha NOVA recebe: {"<posicao no payload>": {"q": ..., "t": ...}}
  v_cf_ord integer; v_cf_item jsonb; v_cf_diff jsonb;
  v_e2_antes jsonb;                     -- [e2 grade] retrato da grade do card de ANTES (nulo = card interno)
  v_e2_estado text;                     -- [e2 grade] quem manda na grade do card comprado: livre | oc | real
  v_e2_pula boolean := false;           -- [e2 grade] card comprado com a Explosao ja enviada ao PCP e sem recebimento: as linhas da Explosao ficam como estao
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT tenant_id INTO v_tenant FROM public.modelos WHERE id = _modelo_id;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Modelo não encontrado';
  END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este modelo';
  END IF;

  -- [e2 grade] ordem unica de travas de um card comprado (card, CAD, card, produto) e retrato da grade de ANTES; card interno: nulo e nada muda
  PERFORM public._grade_comprado_travar_card(_modelo_id);
  v_e2_antes := public._grade_comprado_foto_card(_modelo_id);
  v_e2_estado := public._grade_comprado_estado_card(_modelo_id);
  -- [e2 grade] card comprado: variante_numero fora de ^[0-9]{1,9}$ (o ::integer do gravador aceitaria ' 2' e '+2') recusa antes de gravar; card interno nao passa por aqui
  IF v_e2_antes IS NOT NULL THEN
    PERFORM public._grade_comprado_exige_linhas(_grades);
  END IF;

  -- [fechamento Task 3] custo fechado BARRA o CAD de mexer no consumo (decisao do dono) - SEM bypass de sistema aqui.
  PERFORM public._custo_fechado_barra(_modelo_id, false);

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    WHERE (tt->>'artigo_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.artigos x WHERE x.id=(tt->>'artigo_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Artigo de outra loja no CAD' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'variantes')='array' THEN tt->'variantes' ELSE '[]'::jsonb END) vv
    WHERE (vv->>'variante_tecido_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id=(vv->>'variante_tecido_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Variante de tecido de outra loja no CAD' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_aviamentos)='array' THEN _aviamentos ELSE '[]'::jsonb END) aa
    WHERE (aa->>'aviamento_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.aviamentos x WHERE x.id=(aa->>'aviamento_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Aviamento de outra loja no CAD' USING ERRCODE='42501'; END IF;

  -- Variante de aviamento (opcional): tem de pertencer ao tenant E ao aviamento da MESMA linha.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_aviamentos)='array' THEN _aviamentos ELSE '[]'::jsonb END) aa
    WHERE (aa->>'variante_aviamento_id') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.variantes_aviamento va
        WHERE va.id = (aa->>'variante_aviamento_id')::uuid
          AND va.tenant_id = v_tenant
          AND va.aviamento_id = (aa->>'aviamento_id')::uuid)
  ) THEN RAISE EXCEPTION 'Variante de aviamento inválida (não pertence ao aviamento/loja) no CAD' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_etiquetas)='array' THEN _etiquetas ELSE '[]'::jsonb END) ee
    WHERE (ee->>'etiqueta_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.etiquetas x WHERE x.id=(ee->>'etiqueta_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Etiqueta de outra loja no CAD' USING ERRCODE='42501'; END IF;

  SELECT id INTO v_cad_id FROM public.cad WHERE modelo_id = _modelo_id;
  IF v_cad_id IS NULL THEN
    -- [seg s1 M2] CAD so nasce depois da Ordem de Criacao (a tela ja nao cria - D2 da F3.3): CAD sem Ordem deixava o card
    -- impossivel de excluir (FK cad.modelo_id NO ACTION). ASCII (tela: erro-mensagem.ts).
    IF NOT coalesce((SELECT m.ordem_criacao_enviada FROM public.modelos m WHERE m.id = _modelo_id), false) THEN
      RAISE EXCEPTION 'cad_sem_ordem: envie a Ordem de Criacao antes de gravar o CAD' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.cad (modelo_id, status_corte)
    VALUES (_modelo_id, 'pendente')
    RETURNING id INTO v_cad_id;
  END IF;

  -- F5-3 Task 2: fotografa os campos editaveis do CAD antes do delete-and-reinsert.
  SELECT jsonb_object_agg(numero::text||'|'||tipo, tamanho_folha)
    INTO v_aud_tf_antes FROM public.cad_tecidos WHERE cad_id = v_cad_id;
  SELECT jsonb_object_agg(ct.numero::text||'|'||ct.tipo||'|'||ctv.ordem::text,
                          jsonb_build_object('qf', ctv.quantidade_folhas, 'mp', ctv.metragem_planejada))
    INTO v_aud_var_antes
    FROM public.cad_tecido_variantes ctv
    JOIN public.cad_tecidos ct ON ct.id = ctv.cad_tecido_id
   WHERE ct.cad_id = v_cad_id;
  SELECT observacoes_molde INTO v_aud_molde_antes FROM public.cad WHERE id = v_cad_id;

  -- [430000] fotografa a conferencia (por par) ANTES do delete-and-reinsert: o INSERT abaixo a devolve e o que sumiu vai para a Auditoria. Sem a foto nao ha como preservar: se falhar, o Salvar falha (nada grava).
  IF v_vazia THEN
    -- [I1] trava a linha do CAD ANTES da foto: outra conexao que gravasse a conferencia entre a foto e o DELETE a faria sumir sem Auditoria.
    -- Esta trava so SOBE: o DELETE logo abaixo ja travava a linha do cad pelo gatilho de bump (cad_aviamentos / cad_etiquetas / cad_tecido_variantes; cad_grades NAO trava). Daqui ate o DELETE so ha leituras: nada novo entra no meio e a ordem de travas (card -> CAD -> linha do cad -> ... -> modelos) fica como estava.
    SELECT coalesce(cf_cd.enviado_corte, false) INTO v_cf_cortado FROM public.cad cf_cd WHERE cf_cd.id = v_cad_id FOR UPDATE;
    SELECT coalesce(jsonb_object_agg(cf_g.cf_k, cf_g.cf_l), '{}'::jsonb) INTO v_cf_avi FROM (
      SELECT coalesce(ca.aviamento_id::text, '') || '|' || coalesce(ca.variante_aviamento_id::text, '') AS cf_k,
             jsonb_agg(jsonb_build_object('c', coalesce(ca.consumo, 0), 'q', ca.quantidade_separar)
                       ORDER BY coalesce(ca.consumo, 0), ca.quantidade_separar DESC NULLS LAST, ca.id) AS cf_l
        FROM public.cad_aviamentos ca WHERE ca.cad_id = v_cad_id GROUP BY 1) cf_g;
    SELECT coalesce(jsonb_object_agg(cf_g.cf_k, cf_g.cf_l), '{}'::jsonb) INTO v_cf_etq FROM (
      SELECT coalesce(ce.etiqueta_id::text, '') || '|' || coalesce(ce.cor_id::text, '') AS cf_k,
             jsonb_agg(jsonb_build_object('c', coalesce(ce.consumo, 0), 'q', ce.quantidade_enviar, 't', coalesce(ce.enviar_por_tamanho, '{}'::jsonb))
                       ORDER BY coalesce(ce.consumo, 0), ce.quantidade_enviar DESC NULLS LAST, ce.id) AS cf_l
        FROM public.cad_etiquetas ce WHERE ce.cad_id = v_cad_id GROUP BY 1) cf_g;
  END IF;
  DELETE FROM public.cad_tecidos WHERE cad_id = v_cad_id;          -- cascateia variantes
  DELETE FROM public.cad_aviamentos WHERE cad_id = v_cad_id;
  DELETE FROM public.cad_etiquetas WHERE cad_id = v_cad_id;

  IF v_has_grades THEN
    -- [e2 grade] comprado ja enviado ao PCP e sem recebimento: so o Salvar confirmado da Explosao muda as linhas dela (planejada e real)
    v_e2_pula := v_e2_antes IS NOT NULL AND v_e2_estado IS NOT NULL AND v_e2_estado <> 'real' AND coalesce((SELECT cx.enviado_corte FROM public.cad cx WHERE cx.id = v_cad_id), false);
    SELECT EXISTS(SELECT 1 FROM public.controle_qualidade q
                  WHERE q.cad_id = v_cad_id AND q.status = 'confirmado')
      INTO v_cq_confirmado;
    -- [e2 grade] com recebimento a grade real e preservada como com o controle de qualidade confirmado
    IF v_e2_estado = 'real' AND v_e2_antes IS NOT NULL THEN
      v_cq_confirmado := true;
    END IF;
    IF v_cq_confirmado THEN
      SELECT COALESCE(jsonb_object_agg(
               cg.variante_numero::text,
               jsonb_build_object('gr', cg.grades_reais, 'gt', cg.grade_total_real)
             ), '{}'::jsonb)
        INTO v_reais
        FROM public.cad_grades cg
       WHERE cg.cad_id = v_cad_id;
    END IF;

    IF NOT v_e2_pula THEN
      DELETE FROM public.cad_grades WHERE cad_id = v_cad_id;
    END IF;

    -- [E1 T2] a grade do CARD (modelo_grades) e gravada pela gravacao UNICA (so a diferenca; total = soma; Programada preservada/capturada; `_proporcoes` = o parametro).
    -- Modo TAMANHOS, 'recusa': linha MUDADA que nao fecha da P0001 grade_nao_fecha; a legada intocada passa. Linha sem peca nao e gravada.
    SELECT coalesce(jsonb_agg(jsonb_build_object(
           'variante_numero', (x.value ->> 'variante_numero')::integer,
           'grade_total', x.value -> 'grade_total',
           'grades', CASE WHEN jsonb_typeof(x.value -> 'grades') = 'object' THEN x.value -> 'grades' ELSE '{}'::jsonb END,
           'confirma_sobra', x.value -> 'confirma_sobra')
         ORDER BY x.ord), '[]'::jsonb)
    INTO v_gr_linhas
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_grades) = 'array' THEN _grades ELSE '[]'::jsonb END) WITH ORDINALITY AS x(value, ord);
    PERFORM public._e1_grade_gravar(_modelo_id, v_gr_linhas, _proporcoes, 'recusa');

    -- as cad_grades PLANEJADAS copiam o RESULTADO da gravacao (as linhas que ficaram no card), com a Grade Real preservada se o CQ ja esta confirmado.
    -- [E1 delta da sobra, 16/dez, 13.4] O CAD le os TAMANHOS: o total planejado/real = a SOMA dos tamanhos da linha (card com sobra confirmada: 74 no card, 72 no CAD), nao o `grade_total` digitado.
    FOR v_mg IN SELECT mg.variante_numero, mg.grades, mg.grade_total, coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(CASE WHEN jsonb_typeof(mg.grades) = 'object' THEN mg.grades ELSE '{}'::jsonb END) AS ce), 0) AS soma FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo_id AND NOT v_e2_pula ORDER BY mg.variante_numero LOOP
      v_key := v_mg.variante_numero::text;

      INSERT INTO public.cad_grades
        (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
      VALUES (v_cad_id, v_mg.variante_numero, v_mg.grades,
              CASE WHEN v_cq_confirmado AND v_reais ? v_key THEN v_reais->v_key->'gr' ELSE v_mg.grades END,
              COALESCE(v_mg.soma, 0),
              CASE WHEN v_cq_confirmado AND v_reais ? v_key THEN COALESCE((v_reais->v_key->>'gt')::int, 0) ELSE COALESCE(v_mg.soma, 0) END);
    END LOOP;

    IF v_cq_confirmado THEN
      FOR v_key IN SELECT jsonb_object_keys(v_reais) LOOP
        IF NOT EXISTS (SELECT 1 FROM public.cad_grades WHERE cad_id = v_cad_id AND variante_numero = v_key::int) THEN
          INSERT INTO public.cad_grades
            (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
          VALUES (v_cad_id, v_key::int, '{}'::jsonb, v_reais->v_key->'gr', 0, COALESCE((v_reais->v_key->>'gt')::int, 0));
        END IF;
      END LOOP;
    END IF;
  END IF;

  -- [e2 grade] card comprado: o produto acompanha a grade que acabou de ser gravada (so as cores que mudaram neste Salvar; recusa com pedido ou recebimento)
  IF v_e2_antes IS NOT NULL THEN
    PERFORM public._grade_comprado_card_para_produto(_modelo_id, v_e2_antes, 'Grade espelhada do card', false);
  END IF;

  -- Tecidos + variantes
  IF jsonb_typeof(_tecidos) = 'array' THEN
    FOR t IN SELECT value FROM jsonb_array_elements(COALESCE(_tecidos, '[]'::jsonb)) LOOP
      INSERT INTO public.cad_tecidos
        (cad_id, artigo_id, numero, tipo, consumo_cad, loss_percent_cad, custo_cad, tamanho_folha)
      VALUES
        (v_cad_id, (t->>'artigo_id')::uuid, (t->>'numero')::int, COALESCE(t->>'tipo', 'tecido'),
         COALESCE((t->>'consumo_cad')::numeric, 0), COALESCE((t->>'loss_percent_cad')::numeric, 0),
         COALESCE((t->>'custo_cad')::numeric, 0), COALESCE((t->>'tamanho_folha')::numeric, 0))
      RETURNING id INTO v_new_tid;

      IF jsonb_typeof(t->'variantes') = 'array' THEN
        FOR v IN SELECT value FROM jsonb_array_elements(t->'variantes') LOOP
          INSERT INTO public.cad_tecido_variantes
            (cad_tecido_id, variante_tecido_id, ordem, multiplicador, quantidade_folhas, metragem_planejada, metragem_enviada)
          VALUES
            (v_new_tid, (v->>'variante_tecido_id')::uuid, (v->>'ordem')::int,
             COALESCE(NULLIF(v->>'multiplicador','')::numeric, 1), COALESCE((v->>'quantidade_folhas')::numeric, 0),
             COALESCE((v->>'metragem_planejada')::numeric, 0), COALESCE((v->>'metragem_enviada')::numeric, 0));
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  -- Poda variantes DELETADAS (não estão mais no tecido-1) de cad_grades/cq/direcionamento e a
  -- baixa de estoque órfã. Helper compartilhado (localiza mudanças futuras da poda).
  -- [e2 grade] card comprado NUNCA poda: nao tem Tecido 1 e a poda apagaria o card inteiro
  IF v_e2_antes IS NULL THEN
    PERFORM public._poda_variantes_cad(v_cad_id, _modelo_id);
  END IF;

  -- [E1 T2] a gravacao unica da grade (acima) ja escreveu `_proporcoes` quando mudou; aqui so o que ainda difere (IS DISTINCT FROM: sem escrita a toa) - segue valendo
  -- quando `_grades` vem vazio (a gravacao unica nem roda) e quando `_proporcoes` e NULL (vira {} como sempre).
  UPDATE public.modelos SET proporcoes = COALESCE(_proporcoes, '{}'::jsonb) WHERE id = _modelo_id AND proporcoes IS DISTINCT FROM COALESCE(_proporcoes, '{}'::jsonb);

  IF jsonb_typeof(_aviamentos) = 'array' THEN
    IF v_vazia THEN
      -- [430000] a que linha nova vai cada conferencia (por grupo aviamento x variante): ver as regras (a), (b), (c) no cabecalho da migration
      v_cf_ord := 0;
      SELECT coalesce(jsonb_object_agg(cf_r.cf_id, jsonb_build_object('q', cf_r.cf_q)), '{}'::jsonb) INTO v_cf_map FROM (
        WITH cf_nw AS (
          SELECT cf_x.ord AS cf_ord, cf_x.ord::text AS cf_id,
                 coalesce(((cf_x.value ->> 'aviamento_id')::uuid)::text, '') || '|' || coalesce((NULLIF(cf_x.value ->> 'variante_aviamento_id', '')::uuid)::text, '') AS cf_k,
                 COALESCE((cf_x.value ->> 'consumo')::numeric, 0) AS cf_c
            FROM jsonb_array_elements(COALESCE(_aviamentos, '[]'::jsonb)) WITH ORDINALITY AS cf_x(value, ord)
        ), cf_old AS (
          SELECT cf_j.key AS cf_k, cf_i.idx AS cf_idx, (cf_i.value ->> 'c')::numeric AS cf_c, (cf_i.value ->> 'q')::numeric AS cf_q
            FROM jsonb_each(v_cf_avi) cf_j CROSS JOIN LATERAL jsonb_array_elements(cf_j.value) WITH ORDINALITY AS cf_i(value, idx)
        ), cf_nn AS (
          SELECT cf_k, count(*) AS cf_n FROM cf_nw GROUP BY cf_k
        ), cf_oo AS (
          SELECT cf_k, count(*) AS cf_n, sum(cf_q) AS cf_soma FROM cf_old GROUP BY cf_k
        ), cf_p1 AS (  -- 1a passada: a linha de consumo igual (a n-esima de cada consumo)
          SELECT cf_a.cf_ord, cf_a.cf_k, cf_b.cf_idx
            FROM (SELECT cf_w.cf_ord, cf_w.cf_k, cf_w.cf_c, row_number() OVER (PARTITION BY cf_w.cf_k, cf_w.cf_c ORDER BY cf_w.cf_ord) AS cf_r FROM cf_nw cf_w) cf_a
            JOIN (SELECT cf_o.cf_k, cf_o.cf_idx, cf_o.cf_c, row_number() OVER (PARTITION BY cf_o.cf_k, cf_o.cf_c ORDER BY cf_o.cf_idx) AS cf_r FROM cf_old cf_o) cf_b
              ON cf_b.cf_k = cf_a.cf_k AND cf_b.cf_c = cf_a.cf_c AND cf_b.cf_r = cf_a.cf_r
        ), cf_p2 AS (  -- 2a passada: as sobras, pela posicao
          SELECT cf_a.cf_ord, cf_a.cf_k, cf_b.cf_idx
            FROM (SELECT cf_w.cf_ord, cf_w.cf_k, row_number() OVER (PARTITION BY cf_w.cf_k ORDER BY cf_w.cf_c, cf_w.cf_ord) AS cf_r
                    FROM cf_nw cf_w WHERE NOT EXISTS (SELECT 1 FROM cf_p1 cf_x WHERE cf_x.cf_ord = cf_w.cf_ord)) cf_a
            JOIN (SELECT cf_o.cf_k, cf_o.cf_idx, row_number() OVER (PARTITION BY cf_o.cf_k ORDER BY cf_o.cf_idx) AS cf_r
                    FROM cf_old cf_o WHERE NOT EXISTS (SELECT 1 FROM cf_p1 cf_x WHERE cf_x.cf_k = cf_o.cf_k AND cf_x.cf_idx = cf_o.cf_idx)) cf_b
              ON cf_b.cf_k = cf_a.cf_k AND cf_b.cf_r = cf_a.cf_r
        ), cf_pp AS (
          SELECT * FROM cf_p1 UNION ALL SELECT * FROM cf_p2
        )
        SELECT cf_nx.cf_ord, cf_nx.cf_id,
               CASE WHEN cf_oo.cf_n = cf_nn.cf_n THEN cf_o.cf_q                         -- (a) mesmo numero de linhas
                    WHEN cf_oo.cf_n IS NULL OR NOT coalesce(v_cf_cortado, false) THEN NULL  -- linha nova do par / (b) mudou e o CAD nao foi cortado
                    WHEN cf_nx.cf_pos = 1 THEN cf_oo.cf_soma                              -- (c) mudou e o CAD foi cortado: o total conferido na 1a linha
                    WHEN cf_oo.cf_soma IS NULL THEN NULL                                  --     (nada conferido = tudo vazio)
                    ELSE 0 END AS cf_q
          FROM (SELECT cf_w.*, row_number() OVER (PARTITION BY cf_w.cf_k ORDER BY cf_w.cf_c, cf_w.cf_ord) AS cf_pos FROM cf_nw cf_w) cf_nx
          JOIN cf_nn ON cf_nn.cf_k = cf_nx.cf_k
          LEFT JOIN cf_oo ON cf_oo.cf_k = cf_nx.cf_k
          LEFT JOIN cf_pp ON cf_pp.cf_ord = cf_nx.cf_ord
          LEFT JOIN cf_old cf_o ON cf_o.cf_k = cf_pp.cf_k AND cf_o.cf_idx = cf_pp.cf_idx
      ) cf_r;
    END IF;
    FOR a IN SELECT value FROM jsonb_array_elements(COALESCE(_aviamentos, '[]'::jsonb)) LOOP
      IF v_vazia THEN
        v_cf_ord := v_cf_ord + 1;
        v_cf_item := v_cf_map -> v_cf_ord::text;  -- (a posicao da linha no payload; a tela nao manda a conferencia)
      END IF;
      INSERT INTO public.cad_aviamentos (cad_id, aviamento_id, numero, consumo, quantidade_enviar, quantidade_separar, variante_aviamento_id)
      VALUES (v_cad_id, (a->>'aviamento_id')::uuid, (a->>'numero')::int, COALESCE((a->>'consumo')::numeric, 0),
              COALESCE((a->>'quantidade_enviar')::numeric, 0),
              -- "a separar": chave ligada = o que a Explosao conferiu (a tela do Sheet nao manda a conferencia); linha nova / sem conferencia = NULL
              CASE WHEN NOT v_vazia THEN COALESCE((a->>'quantidade_separar')::numeric, 0) ELSE (v_cf_item ->> 'q')::numeric END,
              NULLIF(a->>'variante_aviamento_id','')::uuid);
    END LOOP;
  END IF;

  IF jsonb_typeof(_etiquetas) = 'array' THEN
    IF v_vazia THEN
      -- [430000] a que linha nova vai cada conferencia (por par insumo x cor): ver as regras (a), (b), (c) no cabecalho da migration
      v_cf_ord := 0;
      SELECT coalesce(jsonb_object_agg(cf_r.cf_id, jsonb_build_object('q', cf_r.cf_q, 't', cf_r.cf_t)), '{}'::jsonb) INTO v_cf_map FROM (
        WITH cf_nw AS (
          SELECT cf_x.ord AS cf_ord, cf_x.ord::text AS cf_id,
                 coalesce(((cf_x.value ->> 'etiqueta_id')::uuid)::text, '') || '|' || coalesce((NULLIF(cf_x.value ->> 'cor_id', '')::uuid)::text, '') AS cf_k,
                 COALESCE((cf_x.value ->> 'consumo')::numeric, 0) AS cf_c
            FROM jsonb_array_elements(COALESCE(_etiquetas, '[]'::jsonb)) WITH ORDINALITY AS cf_x(value, ord)
        ), cf_old AS (
          SELECT cf_j.key AS cf_k, cf_i.idx AS cf_idx, (cf_i.value ->> 'c')::numeric AS cf_c, (cf_i.value ->> 'q')::numeric AS cf_q, cf_i.value -> 't' AS cf_t
            FROM jsonb_each(v_cf_etq) cf_j CROSS JOIN LATERAL jsonb_array_elements(cf_j.value) WITH ORDINALITY AS cf_i(value, idx)
        ), cf_nn AS (
          SELECT cf_k, count(*) AS cf_n FROM cf_nw GROUP BY cf_k
        ), cf_oo AS (
          SELECT cf_k, count(*) AS cf_n, sum(cf_q) AS cf_soma FROM cf_old GROUP BY cf_k
        ), cf_p1 AS (  -- 1a passada: a linha de consumo igual (a n-esima de cada consumo)
          SELECT cf_a.cf_ord, cf_a.cf_k, cf_b.cf_idx
            FROM (SELECT cf_w.cf_ord, cf_w.cf_k, cf_w.cf_c, row_number() OVER (PARTITION BY cf_w.cf_k, cf_w.cf_c ORDER BY cf_w.cf_ord) AS cf_r FROM cf_nw cf_w) cf_a
            JOIN (SELECT cf_o.cf_k, cf_o.cf_idx, cf_o.cf_c, row_number() OVER (PARTITION BY cf_o.cf_k, cf_o.cf_c ORDER BY cf_o.cf_idx) AS cf_r FROM cf_old cf_o) cf_b
              ON cf_b.cf_k = cf_a.cf_k AND cf_b.cf_c = cf_a.cf_c AND cf_b.cf_r = cf_a.cf_r
        ), cf_p2 AS (  -- 2a passada: as sobras, pela posicao
          SELECT cf_a.cf_ord, cf_a.cf_k, cf_b.cf_idx
            FROM (SELECT cf_w.cf_ord, cf_w.cf_k, row_number() OVER (PARTITION BY cf_w.cf_k ORDER BY cf_w.cf_c, cf_w.cf_ord) AS cf_r
                    FROM cf_nw cf_w WHERE NOT EXISTS (SELECT 1 FROM cf_p1 cf_x WHERE cf_x.cf_ord = cf_w.cf_ord)) cf_a
            JOIN (SELECT cf_o.cf_k, cf_o.cf_idx, row_number() OVER (PARTITION BY cf_o.cf_k ORDER BY cf_o.cf_idx) AS cf_r
                    FROM cf_old cf_o WHERE NOT EXISTS (SELECT 1 FROM cf_p1 cf_x WHERE cf_x.cf_k = cf_o.cf_k AND cf_x.cf_idx = cf_o.cf_idx)) cf_b
              ON cf_b.cf_k = cf_a.cf_k AND cf_b.cf_r = cf_a.cf_r
        ), cf_pp AS (
          SELECT * FROM cf_p1 UNION ALL SELECT * FROM cf_p2
        ), cf_ts AS (  -- "por tamanho" do par somado chave a chave (so numeros), para a regra (c)
          SELECT cf_u.cf_k, jsonb_object_agg(cf_u.cf_tk, cf_u.cf_tv) AS cf_t
            FROM (SELECT cf_o.cf_k, cf_e.key AS cf_tk, sum((cf_e.value #>> '{}')::numeric) AS cf_tv
                    FROM cf_old cf_o CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(cf_o.cf_t) = 'object' THEN cf_o.cf_t ELSE '{}'::jsonb END) cf_e
                   WHERE jsonb_typeof(cf_e.value) = 'number' GROUP BY 1, 2) cf_u
           GROUP BY cf_u.cf_k
        )
        SELECT cf_nx.cf_ord, cf_nx.cf_id,
               CASE WHEN cf_oo.cf_n = cf_nn.cf_n THEN cf_o.cf_q                         -- (a) mesmo numero de linhas
                    WHEN cf_oo.cf_n IS NULL OR NOT coalesce(v_cf_cortado, false) THEN NULL  -- linha nova do par / (b) mudou e o CAD nao foi cortado
                    WHEN cf_nx.cf_pos = 1 THEN cf_oo.cf_soma                              -- (c) mudou e o CAD foi cortado: o total conferido na 1a linha
                    WHEN cf_oo.cf_soma IS NULL THEN NULL                                  --     (nada conferido = tudo vazio)
                    ELSE 0 END AS cf_q,
               CASE WHEN cf_oo.cf_n = cf_nn.cf_n THEN CASE WHEN jsonb_typeof(cf_o.cf_t) = 'object' THEN cf_o.cf_t ELSE '{}'::jsonb END
                    WHEN cf_oo.cf_n IS NULL OR NOT coalesce(v_cf_cortado, false) THEN '{}'::jsonb
                    WHEN cf_nx.cf_pos = 1 THEN coalesce(cf_ts.cf_t, '{}'::jsonb)
                    ELSE '{}'::jsonb END AS cf_t
          FROM (SELECT cf_w.*, row_number() OVER (PARTITION BY cf_w.cf_k ORDER BY cf_w.cf_c, cf_w.cf_ord) AS cf_pos FROM cf_nw cf_w) cf_nx
          JOIN cf_nn ON cf_nn.cf_k = cf_nx.cf_k
          LEFT JOIN cf_oo ON cf_oo.cf_k = cf_nx.cf_k
          LEFT JOIN cf_pp ON cf_pp.cf_ord = cf_nx.cf_ord
          LEFT JOIN cf_old cf_o ON cf_o.cf_k = cf_pp.cf_k AND cf_o.cf_idx = cf_pp.cf_idx
          LEFT JOIN cf_ts ON cf_ts.cf_k = cf_nx.cf_k
      ) cf_r;
    END IF;
    FOR e IN SELECT value FROM jsonb_array_elements(COALESCE(_etiquetas, '[]'::jsonb)) LOOP
      IF v_vazia THEN
        v_cf_ord := v_cf_ord + 1;
        v_cf_item := v_cf_map -> v_cf_ord::text;  -- NULL nunca ocorre (toda linha do payload tem entrada); NULL = linha vazia
      END IF;
      INSERT INTO public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho)
      VALUES (v_cad_id, (e->>'etiqueta_id')::uuid, NULLIF(e->>'cor_id','')::uuid, COALESCE((e->>'consumo')::numeric, 0),
              COALESCE((e->>'quantidade_planejada')::numeric, 0),
              CASE WHEN NOT v_vazia THEN COALESCE((e->>'quantidade_enviar')::numeric, 0) ELSE (v_cf_item ->> 'q')::numeric END,
              CASE WHEN NOT v_vazia THEN COALESCE(e->'enviar_por_tamanho', '{}'::jsonb) ELSE COALESCE(v_cf_item -> 't', '{}'::jsonb) END);
    END LOOP;
  END IF;

  UPDATE public.cad
     SET observacoes_molde = _observacoes_molde,
         data_previsao_corte = COALESCE(_data_previsao_corte, data_previsao_corte)
   WHERE id = v_cad_id;

  -- [Consumo CAD zerado - Task 3] Back-sync CAD->BOM CONDICIONAL: so reflete no BOM o que foi PREENCHIDO no CAD
  -- (consumo_cad > 0). consumo_cad 0 = nao preenchido = NAO escreve no BOM (salvar CAD vazio NAO zera o BOM/Plan).
  -- O %loss so reflete quando o loss do CAD > 0; senao PRESERVA o do BOM (decisao do dono 03/dez: preencher so o
  -- consumo no CAD, com loss_cad 0, NAO pode zerar o loss que o BOM ja tinha).
  UPDATE public.modelo_tecidos mt
     SET consumo = ct.consumo_cad,
         loss_percent = CASE WHEN ct.loss_percent_cad > 0 THEN ct.loss_percent_cad ELSE mt.loss_percent END
    FROM public.cad_tecidos ct
   WHERE ct.cad_id = v_cad_id AND mt.modelo_id = _modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero
     AND ct.consumo_cad > 0;

  -- [Consumo CAD zerado - Task 3, Etapa 2c] Reflexo DESCE ao Plan. Tecido: o slot daquele modelo acompanha o consumo
  -- preenchido no CAD (SO consumo_cad > 0; consumo 0 nao cascateia para o Plan). Loja sem slot = 0 linhas (no-op).
  UPDATE public.plan_tecido_materiais pm
     SET consumo = ct.consumo_cad
    FROM public.cad_tecidos ct
    JOIN public.plan_tecido_slots s ON s.modelo_id = _modelo_id AND s.tenant_id = v_tenant
   WHERE ct.cad_id = v_cad_id AND pm.slot_id = s.id AND pm.tipo = ct.tipo AND pm.numero = ct.numero
     AND ct.consumo_cad > 0;

  -- F5-3 Task 2: DIFF RESUMIDO do CAD (campos editaveis). Protegido: nunca derruba o Salvar.
  BEGIN
    WITH
    tf AS (  -- tamanho_folha por numero|tipo
      SELECT COALESCE(v_aud_tf_antes, '{}'::jsonb) ant,
             (SELECT COALESCE(jsonb_object_agg(numero::text||'|'||tipo, tamanho_folha), '{}'::jsonb)
                FROM public.cad_tecidos WHERE cad_id = v_cad_id) dep),
    tfk AS (SELECT DISTINCT k FROM tf, jsonb_object_keys(tf.ant || tf.dep) k),
    tfd AS (
      SELECT 'Tecido '||split_part(k,'|',1)||' · tamanho da folha' rot,
             NULLIF((SELECT ant->>k FROM tf), '')::numeric de,
             NULLIF((SELECT dep->>k FROM tf), '')::numeric para
        FROM tfk),
    var AS (  -- quantidade_folhas / metragem_planejada por numero|tipo|ordem
      SELECT COALESCE(v_aud_var_antes, '{}'::jsonb) ant,
             (SELECT COALESCE(jsonb_object_agg(ct.numero::text||'|'||ct.tipo||'|'||ctv.ordem::text,
                        jsonb_build_object('qf', ctv.quantidade_folhas, 'mp', ctv.metragem_planejada)), '{}'::jsonb)
                FROM public.cad_tecido_variantes ctv
                JOIN public.cad_tecidos ct ON ct.id = ctv.cad_tecido_id
               WHERE ct.cad_id = v_cad_id) dep),
    vark AS (SELECT DISTINCT k FROM var, jsonb_object_keys(var.ant || var.dep) k),
    vard AS (
      SELECT 'Tecido '||split_part(k,'|',1)||' v'||split_part(k,'|',3) rot,
             (SELECT ant->k FROM var) ja, (SELECT dep->k FROM var) jd
        FROM vark)
    SELECT jsonb_strip_nulls(jsonb_object_agg(kk, vv)) INTO v_aud_diff FROM (
      SELECT rot kk, jsonb_build_object('de', de, 'para', para) vv FROM tfd WHERE de IS DISTINCT FROM para
      UNION ALL
      SELECT rot||' · qtd folhas' kk, jsonb_build_object('de', (ja->>'qf')::numeric, 'para', (jd->>'qf')::numeric) vv
        FROM vard WHERE (ja->>'qf') IS DISTINCT FROM (jd->>'qf')
      UNION ALL
      SELECT rot||' · metragem planejada' kk, jsonb_build_object('de', (ja->>'mp')::numeric, 'para', (jd->>'mp')::numeric) vv
        FROM vard WHERE (ja->>'mp') IS DISTINCT FROM (jd->>'mp')
    ) s;
    IF _observacoes_molde IS DISTINCT FROM v_aud_molde_antes THEN
      v_aud_diff := COALESCE(v_aud_diff, '{}'::jsonb)
        || jsonb_build_object('Observações do molde', jsonb_build_object('de', v_aud_molde_antes, 'para', _observacoes_molde));
    END IF;
    IF v_vazia THEN
      -- [430000] conferencia que existia e NAO voltou (o par saiu do BOM, ficou vazio pela regra (b) ou diminuiu) e linhas juntadas com o CAD cortado (regra (c)): 1 entrada por par
      SELECT coalesce(jsonb_object_agg(cf_d.cf_rot || CASE WHEN cf_d.cf_n > 1 THEN ' (' || cf_d.cf_n || ')' ELSE '' END,
                                             jsonb_build_object('de', cf_d.cf_de, 'para', cf_d.cf_para)), '{}'::jsonb) INTO v_cf_diff
        FROM (SELECT cf_u.*, row_number() OVER (PARTITION BY cf_u.cf_rot ORDER BY cf_u.cf_kk) AS cf_n FROM (
          SELECT cf_z.cf_rot, cf_z.cf_de, cf_z.cf_para, cf_z.cf_k AS cf_kk
            FROM (
              SELECT cf_x.cf_k,
                     cf_x.cf_rot0 || CASE WHEN cf_x.cf_modo = 'l' THEN ' (linhas do par mudaram)' ELSE '' END AS cf_rot,
                     CASE WHEN cf_x.cf_modo = 'l' THEN to_jsonb(cf_x.cf_lista) ELSE to_jsonb(cf_x.cf_v) END AS cf_de,
                     CASE WHEN cf_x.cf_modo = 'l' THEN to_jsonb(trim_scale(cf_x.cf_v)::text || repeat(' + 0', (cf_x.cf_dn - 1)::integer)) ELSE to_jsonb(cf_x.cf_dv) END AS cf_para
                FROM (
                  SELECT cf_ant.cf_k, cf_ant.cf_v, cf_ant.cf_lista, cf_dep.cf_v AS cf_dv, cf_dep.cf_n AS cf_dn,
                         coalesce(cf_a.codigo_nome, 'Aviamento') || ' · '
                           || coalesce(nullif(concat_ws(' - ', nullif(btrim(cf_va.nome_variante), ''), cf_c.nome, cf_ap.nome), ''), 'Sem variante')
                           || ' — a separar' AS cf_rot0,
                         CASE WHEN cf_ant.cf_v IS NULL THEN NULL
                              WHEN cf_ant.cf_v IS DISTINCT FROM cf_dep.cf_v THEN 's'
                              WHEN coalesce(v_cf_cortado, false) AND coalesce(cf_dep.cf_n, 0) > 0 AND cf_dep.cf_n <> cf_ant.cf_n THEN 'l' END AS cf_modo
                    FROM (SELECT cf_j.key AS cf_k, jsonb_array_length(cf_j.value) AS cf_n,
                                 (SELECT sum((cf_q.value ->> 'q')::numeric) FROM jsonb_array_elements(cf_j.value) cf_q) AS cf_v,
                                 (SELECT string_agg(coalesce(trim_scale((cf_q.value ->> 'q')::numeric)::text, 'vazio'), ' + ' ORDER BY cf_q.idx)
                                    FROM jsonb_array_elements(cf_j.value) WITH ORDINALITY AS cf_q(value, idx)) AS cf_lista
                            FROM jsonb_each(v_cf_avi) cf_j) cf_ant
                    LEFT JOIN (SELECT coalesce(ca.aviamento_id::text, '') || '|' || coalesce(ca.variante_aviamento_id::text, '') AS cf_k, sum(ca.quantidade_separar) AS cf_v, count(*) AS cf_n
                                 FROM public.cad_aviamentos ca WHERE ca.cad_id = v_cad_id GROUP BY 1) cf_dep ON cf_dep.cf_k = cf_ant.cf_k
                    LEFT JOIN public.aviamentos cf_a ON cf_a.id = NULLIF(split_part(cf_ant.cf_k, '|', 1), '')::uuid
                    LEFT JOIN public.variantes_aviamento cf_va ON cf_va.id = NULLIF(split_part(cf_ant.cf_k, '|', 2), '')::uuid
                    LEFT JOIN public.cores cf_c ON cf_c.id = cf_va.cor_id
                    LEFT JOIN public.cores_apelido cf_ap ON cf_ap.id = cf_va.cor_apelido_id
                ) cf_x
               WHERE cf_x.cf_modo IS NOT NULL
            ) cf_z
          UNION ALL
          SELECT cf_z.cf_rot, cf_z.cf_de, cf_z.cf_para, cf_z.cf_k AS cf_kk
            FROM (
              SELECT cf_x.cf_k,
                     cf_x.cf_rot0 || CASE WHEN cf_x.cf_modo = 'l' THEN ' (linhas do par mudaram)' ELSE '' END AS cf_rot,
                     CASE WHEN cf_x.cf_modo = 'l' THEN to_jsonb(cf_x.cf_lista) ELSE to_jsonb(cf_x.cf_v) END AS cf_de,
                     CASE WHEN cf_x.cf_modo = 'l' THEN to_jsonb(trim_scale(cf_x.cf_v)::text || repeat(' + 0', (cf_x.cf_dn - 1)::integer)) ELSE to_jsonb(cf_x.cf_dv) END AS cf_para
                FROM (
                  SELECT cf_ant.cf_k, cf_ant.cf_v, cf_ant.cf_lista, cf_dep.cf_v AS cf_dv, cf_dep.cf_n AS cf_dn,
                         coalesce(cf_e.nome, 'Insumo') || coalesce(' · ' || cf_c2.nome, '') || ' — a enviar' AS cf_rot0,
                         CASE WHEN cf_ant.cf_v IS NULL THEN NULL
                              WHEN cf_ant.cf_v IS DISTINCT FROM cf_dep.cf_v THEN 's'
                              WHEN coalesce(v_cf_cortado, false) AND coalesce(cf_dep.cf_n, 0) > 0 AND cf_dep.cf_n <> cf_ant.cf_n THEN 'l' END AS cf_modo
                    FROM (SELECT cf_j.key AS cf_k, jsonb_array_length(cf_j.value) AS cf_n,
                                 (SELECT sum((cf_q.value ->> 'q')::numeric) FROM jsonb_array_elements(cf_j.value) cf_q) AS cf_v,
                                 (SELECT string_agg(coalesce(trim_scale((cf_q.value ->> 'q')::numeric)::text, 'vazio'), ' + ' ORDER BY cf_q.idx)
                                    FROM jsonb_array_elements(cf_j.value) WITH ORDINALITY AS cf_q(value, idx)) AS cf_lista
                            FROM jsonb_each(v_cf_etq) cf_j) cf_ant
                    LEFT JOIN (SELECT coalesce(ce.etiqueta_id::text, '') || '|' || coalesce(ce.cor_id::text, '') AS cf_k, sum(ce.quantidade_enviar) AS cf_v, count(*) AS cf_n
                                 FROM public.cad_etiquetas ce WHERE ce.cad_id = v_cad_id GROUP BY 1) cf_dep ON cf_dep.cf_k = cf_ant.cf_k
                    LEFT JOIN public.etiquetas cf_e ON cf_e.id = NULLIF(split_part(cf_ant.cf_k, '|', 1), '')::uuid
                    LEFT JOIN public.cores cf_c2 ON cf_c2.id = NULLIF(split_part(cf_ant.cf_k, '|', 2), '')::uuid
                ) cf_x
               WHERE cf_x.cf_modo IS NOT NULL
            ) cf_z
        ) cf_u) cf_d;
      v_aud_diff := COALESCE(v_aud_diff, '{}'::jsonb) || v_cf_diff;
    END IF;
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'CAD', 'cad', v_aud_diff);
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o Salvar
  END;

  -- [E1 T2, R5] o Salvar do CAD tambem liga o forro/Tecido 2 no card e re-deriva a copia do plano (2a chamada na mesma txn = nenhuma escrita)
  PERFORM public._e1_card_ligar_forros(_modelo_id);
  PERFORM public._e1_plano_derivar(_modelo_id);

  RETURN v_cad_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public._aplicar_sim_no_modelo_core(_modelo_id uuid, _oc_id uuid, _variantes jsonb, _grade jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid; v_tid uuid; v_artigo uuid; r jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  SELECT tenant_id INTO v_tenant FROM public.modelos WHERE id = _modelo_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Modelo não encontrado'; END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este modelo';
  END IF;

  -- [e2 grade] a simulacao e de tecido e grava linha sem tamanhos: card comprado (revenda ou importado) nao a recebe
  IF EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.origem IN ('revenda', 'importado')) THEN
    RAISE EXCEPTION 'sim_so_card_interno' USING ERRCODE = 'P0001';
  END IF;

  -- Isolamento de tenant: OC + variantes da loja.
  IF _oc_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ocs_tecido WHERE id = _oc_id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'OC de outra loja' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) v
    WHERE (v->>'variante_tecido_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id = (v->>'variante_tecido_id')::uuid AND x.tenant_id = v_tenant)
  ) THEN RAISE EXCEPTION 'Variante de tecido de outra loja' USING ERRCODE = '42501'; END IF;

  -- Artigo do Tecido 1 = artigo do item da OC (as cores compartilham o mesmo artigo).
  SELECT artigo_id INTO v_artigo FROM public.ocs_tecido_itens
   WHERE oc_tecido_id = _oc_id AND artigo_id IS NOT NULL LIMIT 1;

  -- Garante o Tecido 1 (tipo=tecido, numero=1). Cria com consumo 0 (dev/CAD define); se já existe,
  -- PRESERVA o consumo (só alinha o artigo à OC).
  SELECT id INTO v_tid FROM public.modelo_tecidos WHERE modelo_id = _modelo_id AND tipo = 'tecido' AND numero = 1;
  IF v_tid IS NULL THEN
    INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent, custo_previsto)
    VALUES (_modelo_id, v_artigo, 1, 'tecido', 0, 0, 0)
    RETURNING id INTO v_tid;
  ELSIF v_artigo IS NOT NULL THEN
    UPDATE public.modelo_tecidos SET artigo_id = v_artigo WHERE id = v_tid;
  END IF;

  -- Cores (variantes) do Tecido 1 = as da unidade (substitui).
  DELETE FROM public.modelo_tecido_variantes WHERE modelo_tecido_id = v_tid;
  FOR r IN SELECT value FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) LOOP
    IF (r->>'variante_tecido_id') IS NOT NULL THEN
      INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador)
      VALUES (v_tid, (r->>'variante_tecido_id')::uuid, COALESCE((r->>'ordem')::int, 1), 1);
    END IF;
  END LOOP;

  -- Vínculo de OC do Tecido 1 (substitui os do tipo=tecido numero=1).
  DELETE FROM public.modelo_tecido_oc_links WHERE modelo_id = _modelo_id AND tipo = 'tecido' AND numero = 1;
  IF _oc_id IS NOT NULL THEN
    FOR r IN SELECT value FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) LOOP
      IF (r->>'oc_tecido_item_id') IS NOT NULL AND (r->>'variante_tecido_id') IS NOT NULL THEN
        INSERT INTO public.modelo_tecido_oc_links
          (tenant_id, modelo_id, tipo, numero, ordem, variante_tecido_id, oc_tecido_item_id, quantidade_m, prioridade)
        VALUES (v_tenant, _modelo_id, 'tecido', 1, COALESCE((r->>'ordem')::int, 1),
                (r->>'variante_tecido_id')::uuid, (r->>'oc_tecido_item_id')::uuid, 0, 1);
      END IF;
    END LOOP;
  END IF;

  -- Grade (profundidade simulada por cor): grade_total = prof; grades por tamanho fica p/ o dev.
  DELETE FROM public.modelo_grades WHERE modelo_id = _modelo_id;
  FOR r IN SELECT value FROM jsonb_array_elements(COALESCE(_grade,'[]'::jsonb)) LOOP
    INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total)
    VALUES (_modelo_id, (r->>'ordem')::int, '{}'::jsonb, GREATEST(0, COALESCE((r->>'prof')::int, 0)));
  END LOOP;

  -- Reserva de estoque: recalcula no próximo save do Desenvolvimento (BOM).
END;
$function$;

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
  -- [e2 grade] ordem unica de travas ANTES da trava do card da foto de obrigatorios (card comprado da loja de quem chama)
  PERFORM public._grade_comprado_travar_card(_modelo_id);
  -- [obrig 3B] campos obrigatorios: a gravacao da Lista tipo Excel e TRAVA DURA (o segundo argumento false: nenhuma mudanca passa com algum exigido ainda vazio, nem a do proprio exigido);
  -- o Salvar do Sheet grava a grade pelo proprio _core e segue a regra 3. A foto de antes e so do card DESTA loja (ou de quem administra todas, como o _core)
  v_obrig := public._obrig_antes(ARRAY(SELECT m.id FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())));
  PERFORM public._salvar_grade_revenda_core(_modelo_id, _grades, _rev_base);
  PERFORM public._obrig_depois(v_obrig, false);
END
$function$;

CREATE OR REPLACE FUNCTION public.exportar_salvar_grades(_itens jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_itens jsonb := coalesce(_itens, '[]'::jsonb);
  m record;
  r record;
  it record;
  g jsonb;
  c record;
  v_norm jsonb;
  v_vn integer;
  v_out jsonb := '[]'::jsonb;
  v_rev_novo integer;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'exportar_sem_loja' USING ERRCODE = 'P0001';
  END IF;
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'modulo_desligado: produto_acabado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('exportar_dados', 'criacao_planejamento', 'criacao_desenvolvimento');

  IF jsonb_typeof(v_itens) <> 'array' OR jsonb_array_length(v_itens) > 50 THEN
    RAISE EXCEPTION 'Envie no maximo 50 produtos por vez.' USING ERRCODE = 'P0001';
  END IF;
  -- modelo_id de cada item: string com cara de uuid, ANTES de qualquer cast
  IF jsonb_array_length(v_itens) > 0
     AND (SELECT count(*) FILTER (WHERE jsonb_typeof(e.x -> 'modelo_id') IS DISTINCT FROM 'string'
                                       OR NOT (e.x ->> 'modelo_id' ~* '^(\{[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}|[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})$'))
            FROM jsonb_array_elements(v_itens) AS e(x)) > 0 THEN
    RAISE EXCEPTION 'Envie o modelo_id de cada produto.' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(v_itens) > 0 AND (SELECT count(*) FROM jsonb_array_elements(v_itens) AS e(x)) <>
     (SELECT count(DISTINCT (e.x ->> 'modelo_id')::uuid) FROM jsonb_array_elements(v_itens) AS e(x)) THEN
    RAISE EXCEPTION 'Produto repetido na lista - envie cada produto uma vez so.' USING ERRCODE = 'P0001';
  END IF;
  -- rev, quando presente e nao-null: inteiro dentro do range de int32
  IF (SELECT count(*) FILTER (WHERE jsonb_typeof(e.x -> 'rev') NOT IN ('null')
                                  AND (jsonb_typeof(e.x -> 'rev') <> 'number'
                                       OR (e.x -> 'rev')::text::numeric NOT BETWEEN -2147483648 AND 2147483647
                                       OR trunc((e.x -> 'rev')::text::numeric) <> (e.x -> 'rev')::text::numeric))
        FROM jsonb_array_elements(v_itens) AS e(x)
       WHERE e.x ? 'rev') > 0 THEN
    RAISE EXCEPTION 'A revisao (rev) precisa ser um numero inteiro.' USING ERRCODE = 'P0001';
  END IF;

  -- estrutura das grades de TODOS os itens, antes de qualquer escrita
  FOR it IN SELECT e.x AS x FROM jsonb_array_elements(v_itens) AS e(x) LOOP
    IF jsonb_typeof(it.x -> 'grades') IS DISTINCT FROM 'array' OR jsonb_array_length(it.x -> 'grades') = 0 THEN
      RAISE EXCEPTION 'exportar_grades_invalidas: envie grades (lista de variantes) em cada produto' USING ERRCODE = 'P0001';
    END IF;
    FOR g IN SELECT value FROM jsonb_array_elements(it.x -> 'grades') LOOP
      IF jsonb_typeof(g) <> 'object'
         OR jsonb_typeof(g -> 'variante_numero') IS DISTINCT FROM 'number'
         OR (g -> 'variante_numero')::text::numeric < 1
         OR (g -> 'variante_numero')::text::numeric > 1000
         OR trunc((g -> 'variante_numero')::text::numeric) <> (g -> 'variante_numero')::text::numeric
         OR jsonb_typeof(g -> 'grades') IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'exportar_grades_invalidas: variante_numero/grades invalidos' USING ERRCODE = 'P0001';
      END IF;
      FOR c IN SELECT k.key, k.value FROM jsonb_each(g -> 'grades') AS k(key, value) LOOP
        IF NOT (jsonb_typeof(c.value) = 'null'
                OR (jsonb_typeof(c.value) = 'string' AND c.value #>> '{}' = '')
                OR (jsonb_typeof(c.value) = 'number'
                    AND (c.value #>> '{}')::numeric BETWEEN 0 AND 10000000
                    AND trunc((c.value #>> '{}')::numeric) = (c.value #>> '{}')::numeric)) THEN
          RAISE EXCEPTION 'exportar_grades_invalidas: quantidade invalida em %', c.key USING ERRCODE = 'P0001';
        END IF;
      END LOOP;
    END LOOP;
    IF (SELECT count(*) FROM jsonb_array_elements(it.x -> 'grades')) <>
       (SELECT count(DISTINCT (e.value -> 'variante_numero')::text::numeric) FROM jsonb_array_elements(it.x -> 'grades') AS e(value)) THEN
      RAISE EXCEPTION 'exportar_grades_invalidas: variante repetida no produto' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  -- [e2 grade] ordem unica de travas do lote ANTES da trava dos cards: os cards de revenda da loja e os produtos acabados deles, em ordem de id (o que nao e da loja ou nao e revenda fica de fora e segue o relato por item)
  PERFORM public._grade_comprado_travar(
    ARRAY(SELECT x.id FROM public.modelos x WHERE x.tenant_id = v_tenant AND x.origem = 'revenda' AND x.id IN (SELECT (e.x ->> 'modelo_id')::uuid FROM jsonb_array_elements(v_itens) AS e(x))),
    'pa',
    ARRAY(SELECT p.id FROM public.produtos_acabados p WHERE p.tenant_id = v_tenant AND p.modelo_id IN (SELECT x.id FROM public.modelos x WHERE x.tenant_id = v_tenant AND x.origem = 'revenda' AND x.id IN (SELECT (e.x ->> 'modelo_id')::uuid FROM jsonb_array_elements(v_itens) AS e(x)))));

  FOR r IN
    SELECT (e.x ->> 'modelo_id')::uuid AS modelo_id,
           (e.x ->> 'rev')::numeric::integer AS rev_base, e.x -> 'grades' AS grades
      FROM jsonb_array_elements(v_itens) AS e(x)
     ORDER BY (e.x ->> 'modelo_id')::uuid
  LOOP
    SELECT x.rev, x.origem INTO m FROM public.modelos x WHERE x.id = r.modelo_id AND x.tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', 'nao_encontrado_nesta_loja');
      CONTINUE;
    END IF;
    IF m.rev IS DISTINCT FROM r.rev_base THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'conflito');
      CONTINUE;
    END IF;
    IF m.origem IS DISTINCT FROM 'revenda' THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', 'grade_so_revenda');
      CONTINUE;
    END IF;
    -- toda variante enviada tem de ser uma cor (ordem) do produto acabado deste modelo
    v_vn := NULL;
    SELECT (e.value -> 'variante_numero')::text::numeric::integer INTO v_vn
      FROM jsonb_array_elements(r.grades) AS e(value)
     WHERE NOT EXISTS (SELECT 1 FROM public.produtos_acabados pa
                         JOIN public.produto_acabado_variantes v ON v.produto_acabado_id = pa.id
                        WHERE pa.modelo_id = r.modelo_id AND pa.tenant_id = v_tenant
                          AND v.ordem = (e.value -> 'variante_numero')::text::numeric::integer)
     LIMIT 1;
    IF v_vn IS NOT NULL THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', 'variante_inexistente');
      CONTINUE;
    END IF;

    -- normaliza: so celulas > 0 (zero/vazio/null ZERA o tamanho) + grade_total = soma
    SELECT coalesce(jsonb_agg(jsonb_build_object('variante_numero', n.vn, 'grades', n.cel, 'grade_total', n.tot) ORDER BY n.vn), '[]'::jsonb)
      INTO v_norm
      FROM (SELECT (e.value -> 'variante_numero')::text::numeric::integer AS vn,
                   coalesce((SELECT jsonb_object_agg(k.key, k.value) FROM jsonb_each(e.value -> 'grades') AS k(key, value)
                              WHERE jsonb_typeof(k.value) = 'number' AND (k.value #>> '{}')::numeric > 0), '{}'::jsonb) AS cel,
                   coalesce((SELECT sum((k.value #>> '{}')::numeric) FROM jsonb_each(e.value -> 'grades') AS k(key, value)
                              WHERE jsonb_typeof(k.value) = 'number' AND (k.value #>> '{}')::numeric > 0), 0) AS tot
              FROM jsonb_array_elements(r.grades) AS e(value)) n;

    BEGIN  -- sub-savepoint por item: uma trava recusa SO este item (relato parcial)
      PERFORM public._salvar_grade_revenda_core(r.modelo_id, v_norm, r.rev_base);
      SELECT x.rev INTO v_rev_novo FROM public.modelos x WHERE x.id = r.modelo_id AND x.tenant_id = v_tenant;
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'salvo', 'rev_novo', v_rev_novo);
    EXCEPTION
      -- SO as esperadas. Nada de WHEN OTHERS: erro de infra (55P03, 40P01, 23xxx...) propaga e aborta a chamada.
      WHEN SQLSTATE 'P0409' THEN
        v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'conflito');
      WHEN SQLSTATE '42501' OR SQLSTATE 'P0001' THEN
        v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', left(SQLERRM, 200));
    END;
  END LOOP;
  RETURN coalesce(v_out, '[]'::jsonb);
END
$function$;

CREATE OR REPLACE FUNCTION public.salvar_modelo_bom(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_obrig jsonb := '{}'::jsonb;
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501'; END IF;
  -- [seg s3c] permissao de PAGINA no servidor (Reforco de seguranca S3c, P-231 = D2 A; M1): exige EDITAR criacao_desenvolvimento.
  -- Excecao do BOM INICIAL (card novo e Duplicar do Planejamento): modelo SEM nenhuma linha em modelo_tecidos/modelo_aviamentos
  -- tambem aceita criacao_planejamento.
  IF EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
     OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id) THEN
    PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
  ELSE
    PERFORM public._seg_exige_pagina('criacao_desenvolvimento', 'criacao_planejamento');
  END IF;
  -- [obrig 3C] campos obrigatorios: so o card DESTA loja (ou de quem administra todas, como a gravacao) entra na foto de antes. A chave do card vem ANTES de olhar as linhas e o marcador (ordem unica de travas).
  -- Card que JA tem linha em tecidos, aviamentos ou grades = edicao, leva a trava; card sem linhas = passo de criacao, passa SO com o marcador de criacao valido (criado agora, por quem chama).
  IF EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())) THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
    -- [e2 grade] ordem unica de travas (card, CAD, card, produto) ANTES da primeira trava da linha do card; card interno: nada
    PERFORM public._grade_comprado_travar_card(_modelo_id);
    IF EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
       OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id)
       OR EXISTS (SELECT 1 FROM public.modelo_grades WHERE modelo_id = _modelo_id)
       OR NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.obrig_criacao_ate > now() AND m.obrig_criacao_por = auth.uid()) THEN
      v_obrig := public._obrig_antes(ARRAY[_modelo_id]);
    END IF;
  END IF;
  PERFORM public._salvar_modelo_bom_core(_modelo_id, _tecidos, _aviamentos, _grades, _rev_base);
  PERFORM public._obrig_depois(v_obrig);
END $function$;

CREATE OR REPLACE FUNCTION public.salvar_grade_revenda_inicial(_modelo_id uuid, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_obrig jsonb := '{}'::jsonb;
BEGIN
  -- [obrig 3C] porta de CRIACAO da grade da revenda: a primeira gravacao da grade do card novo do Produto Acabado. So o card RECEM-CRIADO por quem chama (marcador de criacao valido) passa sem conferir campos obrigatorios;
  -- sem o marcador valido confere como a RPC irma (trava dura da Lista tipo Excel: o segundo argumento false).
  -- As mesmas conferencias de modulo, de pagina e de posse da RPC irma (a loja de quem chama, ou quem administra todas); so o card que ainda NAO tem nenhuma linha de grade.
  -- A chave do card vem antes de olhar as linhas e o marcador, e a linha do card fica travada em seguida, para duas chamadas ao mesmo tempo nao gravarem as duas.
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'Modulo Produto Acabado (Revenda) nao habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())) THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  -- [e2 grade] ordem unica de travas (card, CAD, card, produto) ANTES da primeira trava da linha do card; card interno: nada
  PERFORM public._grade_comprado_travar_card(_modelo_id);
  PERFORM 1 FROM public.modelos m WHERE m.id = _modelo_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo_id) THEN
    RAISE EXCEPTION 'grade_inicial_ja_existe' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.obrig_criacao_ate > now() AND m.obrig_criacao_por = auth.uid()) THEN
    v_obrig := public._obrig_antes(ARRAY[_modelo_id]);
  END IF;
  PERFORM public._salvar_grade_revenda_core(_modelo_id, _grades, _rev_base);
  PERFORM public._obrig_depois(v_obrig, false);
END
$function$;

CREATE OR REPLACE FUNCTION public.salvar_card_planejamento(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  -- Colunas de modelos que o Salvar do Sheet grava (Draft de modelo-shared.ts + tecidos_planejados). Lista FECHADA.
  c_header_ok constant text[] := ARRAY[
    'nome','ref','estilista_id','linha_id','colecao','colecao_id','subcolecao','semana','mes_id','ano_id',
    'categoria_principal_id','subcategoria1_id','subcategoria2_id','origem','preco_venda','preco_atacado',
    'markup_editado','data_lancamento','data_lancamento_real','tecidos_planejados','status_planejamento','croqui_url','desenho_tecnico_url',
    'fotos_modelo','fotos_referencia','observacoes_gerais','observacoes_mao_obra','versao','modelo_base_id','custo_simulado',
    'data_desenho_tecnico','data_aprovacao','observacoes_tecnicas','motivo_cancelamento','ficha_medida_url',
    'descricao_produto','proporcoes','custos_adicionais','tamanho_tipo','titulo_pagina','peso_kg','comprimento_cm',
    'largura_cm','altura_cm','ncm','preco_anterior',
    'keywords', -- keywords por produto (NULL = herda o padrao da loja)
    'lacrado', 'molde' -- status lacrado molde: Lacrado (boolean NOT NULL) e Molde (texto livre; vazio = NULL)
  ];
  v_tenant uuid;
  v_rev integer;
  v_ruins text;
  v_sets text;
  v_bom_inicial boolean;
  v_proporcoes jsonb;
  v_marcadas jsonb := '{}'::jsonb;
  v_obrig jsonb;
  v_e2_estado text;     -- [e2 grade] estado do produto ligado ao card: livre | oc | real (nulo = sem produto)
  v_e2_muda boolean;    -- [e2 grade] a grade enviada difere da grade de agora do card
BEGIN
  -- 1. login, modulo e portoes de pagina (todos ANTES de qualquer escrita; sem oraculo: id inexistente e sem permissao
  --    dao o mesmo 42501 de pagina porque o portao vem antes da busca).
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');

  -- Posse do card (sem oraculo): o id de outra loja / inexistente e recusado AQUI, antes de qualquer leitura condicional do BOM
  -- (a RPC e DEFINER: sem este check o v_bom_inicial leria o BOM de qualquer loja e a pagina exigida variaria com ele).
  -- Sem trava aqui; o FOR UPDATE (uma vez so) vem no passo 2, depois das advisory.
  SELECT m.tenant_id INTO v_tenant
    FROM public.modelos m
   WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin());
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;

  -- JSON null (e nao so SQL NULL) tambem significa "bloco ausente".
  _header := NULLIF(_header, 'null'::jsonb);
  _bom := NULLIF(_bom, 'null'::jsonb);
  _etiquetas := NULLIF(_etiquetas, 'null'::jsonb);
  _cad := NULLIF(_cad, 'null'::jsonb);
  _mo := NULLIF(_mo, 'null'::jsonb);
  _grade_revenda := NULLIF(_grade_revenda, 'null'::jsonb);
  _revisao := NULLIF(_revisao, 'null'::jsonb);
  _flags := NULLIF(_flags, 'null'::jsonb);
  _colaboradores := NULLIF(_colaboradores, 'null'::jsonb);

  IF _header IS NOT NULL AND jsonb_typeof(_header) <> 'object' THEN
    RAISE EXCEPTION 'header_invalido: esperado um objeto' USING ERRCODE = 'P0001';
  END IF;
  IF _flags IS NOT NULL AND jsonb_typeof(_flags) <> 'object' THEN
    RAISE EXCEPTION 'flags_invalido: esperado um objeto' USING ERRCODE = 'P0001';
  END IF;

  -- [F5] "BOM inicial" (card novo/sem ficha) = modelo SEM tecidos E SEM aviamentos. MESMO criterio de antes (o `_bom`
  -- ja usava este), agora computado tambem quando so `_etiquetas` vem, para os DOIS blocos usarem a mesma regra.
  -- ⚠️ NAO conta insumos de proposito: um card interno recem-criado nasce com os "insumos padrao" da loja (R2) mas sem
  -- tecido — contar insumos classificaria esse card normal como "nao-inicial" e exigiria Desenvolvimento para quem tem
  -- so Planejamento montar o 1o BOM/insumo (regressao). Sem tecido/aviamento = ainda em planejamento = inicial.
  IF _bom IS NOT NULL OR _etiquetas IS NOT NULL THEN
    v_bom_inicial := NOT (EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
                          OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id));
  END IF;

  -- Portoes por bloco = os dos wrappers que a tela chamava antes.
  IF _bom IS NOT NULL THEN
    IF jsonb_typeof(_bom) <> 'object'
       OR jsonb_typeof(_bom->'tecidos') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_bom->'aviamentos') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_bom->'grades') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'bom_invalido: esperado tecidos, aviamentos e grades (listas)' USING ERRCODE = 'P0001';
    END IF;
    IF v_bom_inicial THEN
      PERFORM public._seg_exige_pagina('criacao_desenvolvimento', 'criacao_planejamento');
    ELSE
      PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
    END IF;
  END IF;
  IF _etiquetas IS NOT NULL THEN
    IF jsonb_typeof(_etiquetas) <> 'array' THEN
      RAISE EXCEPTION 'etiquetas_invalidas: esperado uma lista' USING ERRCODE = 'P0001';
    END IF;
    -- [F5] insumos do card novo/vazio (Duplicar) aceitam Planejamento; card ja com ficha segue exigindo Desenvolvimento.
    IF v_bom_inicial THEN
      PERFORM public._seg_exige_pagina('criacao_desenvolvimento', 'criacao_planejamento');
    ELSE
      PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
    END IF;
  END IF;
  IF _cad IS NOT NULL THEN
    IF jsonb_typeof(_cad) <> 'object'
       OR jsonb_typeof(_cad->'tecidos') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_cad->'grades') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_cad->'aviamentos') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_cad->'etiquetas') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'cad_invalido: esperado tecidos, grades, aviamentos e etiquetas (listas)' USING ERRCODE = 'P0001';
    END IF;
    PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
  END IF;
  IF _mo IS NOT NULL THEN
    IF jsonb_typeof(_mo) <> 'array' THEN
      RAISE EXCEPTION 'mo_invalida: esperado uma lista' USING ERRCODE = 'P0001';
    END IF;
    IF NOT (public.user_can_edit('criacao_planejamento') AND public._pode_ver_custos()) THEN
      RAISE EXCEPTION 'mao_obra_sem_permissao: editar criacao_planejamento e ver custos' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF _grade_revenda IS NOT NULL THEN
    IF jsonb_typeof(_grade_revenda) <> 'array' THEN
      RAISE EXCEPTION 'grade_invalida: esperado uma lista' USING ERRCODE = 'P0001';
    END IF;
    IF NOT public.tenant_module_enabled('produto_acabado') THEN
      RAISE EXCEPTION 'Módulo Produto Acabado (Revenda) não habilitado para esta loja' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF _revisao IS NOT NULL AND jsonb_typeof(_revisao) <> 'object' THEN
    RAISE EXCEPTION 'revisao_invalida: esperado um objeto' USING ERRCODE = 'P0001';
  END IF;
  IF _colaboradores IS NOT NULL AND jsonb_typeof(_colaboradores) <> 'array' THEN
    RAISE EXCEPTION 'colaboradores_invalidos: esperado uma lista' USING ERRCODE = 'P0001';
  END IF;

  -- Cabecalho: so colunas da lista fechada.
  IF _header IS NOT NULL THEN
    SELECT string_agg(k, ',' ORDER BY k) INTO v_ruins
      FROM jsonb_object_keys(_header) AS k
     WHERE k <> ALL (c_header_ok);
    IF v_ruins IS NOT NULL THEN
      RAISE EXCEPTION 'header_campo_invalido: %', v_ruins USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- status lacrado molde: Lacrado so aceita booleano JSON (a coluna e NOT NULL: null, texto ou numero = recusa, e nada grava porque a
  -- recusa vem antes de qualquer escrita); Molde e aparado nas pontas ([[:space:]]; vazio = NULL, que e o JSON null para o UPDATE
  -- abaixo). So age quando a chave veio no cabecalho: header sem elas nao mexe nos valores ja gravados.
  IF _header IS NOT NULL AND _header ? 'lacrado' AND jsonb_typeof(_header -> 'lacrado') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'lacrado_invalido: esperado true ou false' USING ERRCODE = 'P0001';
  END IF;
  IF _header IS NOT NULL AND _header ? 'molde' THEN
    _header := jsonb_set(_header, '{molde}',
      coalesce(to_jsonb(nullif(btrim(regexp_replace(coalesce(_header ->> 'molde', ''), '^[[:space:]]+|[[:space:]]+$', '', 'g')), '')), 'null'::jsonb));
  END IF;

  -- 2. travas na ORDEM UNICA (card -> CAD -> linha de modelos) e trava otimista. A posse do card ja foi conferida no passo 1
  --    (antes de qualquer leitura de BOM), entao nao se toma trava de id alheio.
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  PERFORM pg_advisory_xact_lock(hashtext(c.id::text)) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;

  SELECT m.rev INTO v_rev FROM public.modelos m WHERE m.id = _modelo_id FOR UPDATE;
  IF _rev_base IS NOT NULL AND v_rev IS DISTINCT FROM _rev_base THEN
    RAISE EXCEPTION 'conflito_versao: card' USING ERRCODE = 'P0409';
  END IF;

  -- [campos obrigatorios] foto do card ANTES de qualquer escrita ('{}' = loja sem a regra ligada: nada mais custa)
  v_obrig := public._obrig_antes(ARRAY[_modelo_id]);

  -- [fechamento Task 3] custos_adicionais (jsonb no header) faz parte da composicao do custo: trava com custo fechado.
  IF _header IS NOT NULL AND (_header ? 'custos_adicionais') THEN
    PERFORM public._custo_fechado_barra(_modelo_id, true);
  END IF;

  -- [e2 grade] troca de origem de card com produto ligado: (1) so sem pedido nem recebimento (a regra "sem OC" do dono, que antes so a tela garantia); (2) de comprado para interno nunca junto de uma mudanca da grade
  --   (o card interno nao espelha no produto: o Salvar so da origem passa; o Salvar que muda a origem E a grade recusa e nada grava). Grade enviada = estado completo de cada bloco; o CAD so conta com lista nao vazia
  IF _header IS NOT NULL AND _header ? 'origem'
     AND (_header ->> 'origem') IS DISTINCT FROM (SELECT m.origem FROM public.modelos m WHERE m.id = _modelo_id) THEN
    PERFORM public._grade_comprado_travar_card(_modelo_id);
    v_e2_estado := public._grade_comprado_estado_card(_modelo_id);
    IF v_e2_estado IS NOT NULL AND v_e2_estado <> 'livre' THEN
      RAISE EXCEPTION 'origem_com_oc' USING ERRCODE = 'P0001';
    END IF;
    IF (_header ->> 'origem') = 'interno' AND EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.origem IN ('revenda', 'importado')) THEN
      -- [e2 grade] falha FECHADO: linha com variante_numero fora de ^[0-9]{1,9}$ recusa antes de comparar (o ::integer do gravador aceitaria ' 2' e '+2', que um filtro pularia)
      PERFORM public._grade_comprado_exige_linhas(_bom -> 'grades');
      PERFORM public._grade_comprado_exige_linhas(_grade_revenda);
      PERFORM public._grade_comprado_exige_linhas(CASE WHEN jsonb_typeof(_cad -> 'grades') = 'array' THEN _cad -> 'grades' END);
      SELECT EXISTS (
        SELECT 1
          FROM (VALUES (_bom -> 'grades'), (_grade_revenda), (CASE WHEN jsonb_typeof(_cad -> 'grades') = 'array' AND jsonb_array_length(_cad -> 'grades') > 0 THEN _cad -> 'grades' END)) AS b(linhas)
         WHERE jsonb_typeof(b.linhas) = 'array'
           AND coalesce((SELECT jsonb_object_agg(((e.value ->> 'variante_numero')::integer)::text, public._grade_comprado_canon(e.value -> 'grades'))
                           FROM jsonb_array_elements(b.linhas) AS e(value)
                          WHERE public._grade_comprado_canon(e.value -> 'grades') <> '{}'::jsonb), '{}'::jsonb)
               IS DISTINCT FROM
               coalesce((SELECT jsonb_object_agg(mg.variante_numero::text, public._grade_comprado_canon(mg.grades))
                           FROM public.modelo_grades mg
                          WHERE mg.modelo_id = _modelo_id AND public._grade_comprado_canon(mg.grades) <> '{}'::jsonb), '{}'::jsonb)) INTO v_e2_muda;
      IF v_e2_muda THEN
        RAISE EXCEPTION 'origem_e_grade_juntas' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  -- 3. cabecalho (so as chaves presentes; o merge/omissao por permissao e decidido pela tela, como antes).
  IF _header IS NOT NULL AND _header <> '{}'::jsonb THEN
    SELECT string_agg(format('%1$I = r.%1$I', k), ', ') INTO v_sets FROM jsonb_object_keys(_header) AS k;
    EXECUTE format(
      'UPDATE public.modelos m SET %s FROM jsonb_populate_record(NULL::public.modelos, $1) r WHERE m.id = $2', v_sets)
      USING _header, _modelo_id;
  END IF;

  -- 4. BOM (rev ja conferido acima: _rev_base => NULL no _core)
  IF _bom IS NOT NULL THEN
    PERFORM public._salvar_modelo_bom_core(_modelo_id, _bom->'tecidos', _bom->'aviamentos', _bom->'grades', NULL);
  END IF;

  -- 5. insumos/etiquetas (diff do estado completo)
  IF _etiquetas IS NOT NULL THEN
    PERFORM public._salvar_etiquetas_modelo_core(_modelo_id, _etiquetas);
  END IF;

  -- 6. CAD (proporcoes ausentes = mantem as do card, nunca zera)
  IF _cad IS NOT NULL THEN
    IF jsonb_typeof(_cad->'proporcoes') = 'object' THEN
      v_proporcoes := _cad->'proporcoes';
    ELSE
      SELECT COALESCE(m.proporcoes, '{}'::jsonb) INTO v_proporcoes FROM public.modelos m WHERE m.id = _modelo_id;
    END IF;
    PERFORM public._salvar_cad_completo_core(
      _modelo_id, _cad->'tecidos', _cad->'grades', _cad->'aviamentos', _cad->'etiquetas', v_proporcoes,
      _cad->>'observacoes_molde', NULLIF(_cad->>'data_previsao_corte', '')::date);
  END IF;

  -- 7. mao de obra por servico (estado completo)
  IF _mo IS NOT NULL THEN
    PERFORM public._salvar_modelo_servico_mo_core(_modelo_id, _mo);
  END IF;

  -- 7b. equipe do card (colaborador + tipo + data; estado completo). Ausente/null = mantem; lista vazia = esvazia a equipe.
  IF _colaboradores IS NOT NULL THEN
    PERFORM public._salvar_modelo_colaboradores_core(_modelo_id, _colaboradores);
  END IF;

  -- 8. grade da revenda
  IF _grade_revenda IS NOT NULL THEN
    PERFORM public._salvar_grade_revenda_core(_modelo_id, _grade_revenda, NULL);
  END IF;

  -- 9. #Erro nas etapas seguintes (so o que o BOM gravado mudou)
  IF _revisao IS NOT NULL THEN
    v_marcadas := public.marcar_revisao_por_mudanca(
      _modelo_id,
      COALESCE((_revisao->>'grade')::boolean, false),
      COALESCE((_revisao->>'consumo')::boolean, false),
      COALESCE((_revisao->>'aviamentos')::boolean, false));
  END IF;

  -- 10. rev atual (o processador adiado do custo pode somar 1 no COMMIT: a tela releia se precisar do rev final)
  SELECT m.rev INTO v_rev FROM public.modelos m WHERE m.id = _modelo_id;
  -- [campos obrigatorios] confere o estado de DEPOIS contra a foto de antes; a recusa desfaz a chamada inteira
  PERFORM public._obrig_depois(v_obrig);

  RETURN jsonb_build_object('modelo_id', _modelo_id, 'rev', v_rev, 'revisao_marcada', COALESCE(v_marcadas, '{}'::jsonb));
END
$function$;

REVOKE EXECUTE ON FUNCTION public._grade_comprado_foto_card(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_estado_card(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_travar_card(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_card_para_produto(uuid, jsonb, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_exige_linhas(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_origem_trava() FROM PUBLIC, anon, authenticated;

-- gatilho trg_aac_e2_origem_oc (so cria se ainda nao existe: a ida pode rodar 2x sem pegar a trava da tabela de novo)
DO $gat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.modelos') AND t.tgname = 'trg_aac_e2_origem_oc' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_aac_e2_origem_oc BEFORE UPDATE OF origem ON public.modelos FOR EACH ROW WHEN (OLD.origem IS DISTINCT FROM NEW.origem) EXECUTE FUNCTION public._grade_comprado_origem_trava();
  END IF;
END
$gat$;

-- Pos-condicao: md5 de cada funcao, ACL das redefinidas igual a de antes, novas DEFINER com search_path = public e EXECUTE fechado para PUBLIC, anon e authenticated (inv. 9)
DO $pos$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._salvar_grade_revenda_core(uuid,jsonb,integer)', 'fd9fc52896cc4fec8072371a8edd7193'),
      ('public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)', '7c3c0fbc506952e1f338806a6eef1c8f'),
      ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', 'a2770de6fd9b977e923df8ee86d8c52d'),
      ('public._aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)', '3b665f6b4fe47366cf785a119106541d'),
      ('public.salvar_grade_revenda(uuid,jsonb,integer)', '14c47d17a808c6799e966a2f8690430f'),
      ('public.exportar_salvar_grades(jsonb)', '0758c950ef7cbb11d56eb94342b5d21d'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '52dea1d74aefeb293904fb22782ed541'),
      ('public.salvar_grade_revenda_inicial(uuid,jsonb,integer)', 'b0e134aa6f0081abd0a0053267669d97'),
      ('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', '16e639b95b1c66c3d6120a4b951c0256')) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9973_pos: % nao ficou no texto esperado', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF coalesce((SELECT string_agg(x.sig || '=' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(x.sig)), ''), E'\n' ORDER BY x.sig)
         FROM (VALUES
      ('public._salvar_grade_revenda_core(uuid,jsonb,integer)'),
      ('public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)'),
      ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)'),
      ('public._aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)'),
      ('public.salvar_grade_revenda(uuid,jsonb,integer)'),
      ('public.exportar_salvar_grades(jsonb)'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)'),
      ('public.salvar_grade_revenda_inicial(uuid,jsonb,integer)'),
      ('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)')) AS x(sig)), '') IS DISTINCT FROM coalesce(current_setting('e2g9973.acl', true), '') THEN
    RAISE EXCEPTION 'e2g9973_pos: a ACL das funcoes redefinidas mudou' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_foto_card(uuid)', 'f7af90656d38a82c34c4bbd13edebf6f'),
      ('public._grade_comprado_estado_card(uuid)', '04929fd020a551c9c232596734d2f885'),
      ('public._grade_comprado_travar_card(uuid)', 'e091c270bb729a698c24cde9974e579f'),
      ('public._grade_comprado_card_para_produto(uuid,jsonb,text,boolean)', '7fa5019d199f99eebf0016539469293e'),
      ('public._grade_comprado_exige_linhas(jsonb)', '7e6b8030af6b99ffd0115986fa75cf71'),
      ('public._grade_comprado_origem_trava()', '7748bb5daf59ccb436343ea647b7004a')) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9973_pos: % nao ficou no texto esperado', f.sig USING ERRCODE = 'P0001';
    END IF;
    IF NOT (SELECT p.prosecdef AND p.proconfig::text = '{search_path=public}' FROM pg_proc p WHERE p.oid = to_regprocedure(f.sig)) THEN
      RAISE EXCEPTION 'e2g9973_pos: % sem DEFINER ou sem search_path = public', f.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('public', to_regprocedure(f.sig), 'EXECUTE')
       OR has_function_privilege('anon', to_regprocedure(f.sig), 'EXECUTE')
       OR has_function_privilege('authenticated', to_regprocedure(f.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'e2g9973_pos: % ficou com EXECUTE aberto (inv. 9)', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.modelos') AND t.tgname = 'trg_aac_e2_origem_oc' AND NOT t.tgisinternal AND t.tgfoid = to_regprocedure('public._grade_comprado_origem_trava()') AND t.tgenabled = 'O' AND t.tgtype = 19 AND pg_get_triggerdef(t.oid) ~ 'BEFORE UPDATE OF origem ON .*modelos FOR EACH ROW WHEN') THEN
    RAISE EXCEPTION 'e2g9973_pos: o gatilho trg_aac_e2_origem_oc nao ficou como esperado (existe, ligado, antes/por linha/update, na funcao certa)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
