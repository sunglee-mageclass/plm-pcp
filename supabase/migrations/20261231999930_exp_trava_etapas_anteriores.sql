-- RECEBIMENTO CONFIRMADO TRAVA AS ETAPAS ANTERIORES (Deploy F / 71o): "se foi confirmado, as etapas anteriores ficam proibidas de mudanca a nao ser que desconfirme".
-- Enquanto o recebimento da Expedicao (controle_qualidade.status = 'confirmado') de um produto INTERNO esta confirmado, o BANCO recusa (P0001, mensagem 'exp_recebimento_confirmado: ...'):
--   * mudar os servicos ate a costura (incluir, excluir, desativar, trocar de servico, datas, quantidades, grade por tamanho, destrinchar) - gatilho trg_zz_exp_trava_servico;
--   * mudar a Explosao/corte (salvar, enviar, metragem, separar aviamento, enviar etiqueta, baixar tecido, reverter o corte) - gancho no _explosao_check_rev e no reverter_corte_tecido;
--   * mudar o material, o BOM e a grade planejada (do CAD e do proprio card) - retrato em salvar_card_planejamento, salvar_cad_completo e salvar_modelo_bom (compara antes e depois do Salvar);
--     e as 2 portas que o retrato nao cobre: a gravacao DIRETA de quem esta logado em modelo_etiquetas (gatilho trg_zz_exp_trava_modelo_etiquetas) e a simulacao do OTB (aplicar_simulacao_modelo);
--   * trocar a ORIGEM do produto (congelada, em qualquer direcao) - gatilho trg_zz_exp_trava_origem;
--   * "Devolver ao Desenvolvimento" - gatilho trg_zz_exp_trava_devolucao (so produto interno).
-- E o 1o Confirmar de um produto interno (salvar_cq com _confirmar) so passa com o card enviado ao corte (modelos.enviado_cad), o corte enviado e todos os servicos ate a costura finalizados (exp_pre_nao_finalizado:).
-- Fora da trava, de proposito: servicos pos-costura, o Salvar da propria Expedicao (o salvar_cq liga a marca app.exp_trava_expedicao='1' so enquanto grava o recebimento no bloco-fonte), colunas LIVRES
-- dos servicos (responsavel, preco, desconto, multa, parcelas, observacao, NF, materiais enviados, peca de foto, M.O.), a Grade Real, o que a baixa grava, preco/custo, revenda e importado, e a loja de outra pessoa.
--
-- O QUE FAZ (ordem do arquivo):
--   1) guarda: objetos de que depende; md5 das 7 funcoes redefinidas (ANTES ou DEPOIS), das 5 neutralizaveis (DEPOIS ou NEUTRO ou ausente) e das 4 auxiliares (DEPOIS ou ausente); gatilho de mesmo nome
--      com outra definicao = recusa; guarda a ACL das 7 redefinidas para conferir no fim (CREATE OR REPLACE nao mexe nela e esta migration nao tem GRANT nem REVOKE nelas).
--   2) 9 funcoes novas (DEFINER, search_path = public, EXECUTE fechado para PUBLIC, anon e authenticated): _exp_recebimento_confirmado_origem, _exp_recebimento_confirmado, _exp_trava_exigir,
--      _exp_pre_finalizado, _exp_explosao_retrato, fn_exp_trava_servico, fn_exp_trava_origem, fn_exp_trava_devolucao, fn_exp_trava_modelo_etiquetas.
--   3) 7 funcoes redefinidas pelo texto vivo mais um gancho cada: _explosao_check_rev, reverter_corte_tecido, salvar_cq, salvar_card_planejamento, salvar_cad_completo, salvar_modelo_bom, aplicar_simulacao_modelo.
--   4) 4 gatilhos BEFORE (nome com zz: rodam depois dos BEFORE que mudam NEW): trg_zz_exp_trava_servico (INSERT/UPDATE/DELETE em producao_terceirizados), trg_zz_exp_trava_origem (UPDATE OF origem em modelos),
--      trg_zz_exp_trava_devolucao (UPDATE OF enviado_cad em modelos), trg_zz_exp_trava_modelo_etiquetas (INSERT/UPDATE/DELETE em modelo_etiquetas, SO para quem grava como authenticated ou anon). Idempotente: gatilho que ja existe nao e recriado.
--   5) pos-condicoes: md5 das 16, ACL das 7 igual a de antes, as 9 novas sem EXECUTE para anon/authenticated/PUBLIC, os 4 gatilhos de pe (e o WHEN do 4o conferido).
--   O gatilho de modelo_etiquetas decide "quem grava" no WHEN do CREATE TRIGGER (current_user), NAO dentro da funcao: dentro de uma funcao DEFINER current_user e o dono, nunca o papel de quem gravou.
--   Assim a funcao fica DEFINER (le o CAD e a Expedicao sem depender da RLS de quem grava) e so dispara na gravacao direta: funcao do banco (o Salvar do card e as outras RPCs, que ja tem o retrato), servidor e CASCADE de FK nao disparam.
--   UPDATE so recusa se mudar modelo_id, etiqueta_id, cor_id, numero, consumo ou loss_percent (custo_previsto fica livre); INSERT e DELETE recusam; trocar a linha de card confere o card de antes e o de depois.
-- Chaves (ordem unica corte_tenant -> card -> CAD -> linha do CQ -> blocos -> linha do card, a da invariante 8): salvar_cq pega a do CAD (a mesma de salvar_terceirizados), depois a LINHA do CQ (FOR UPDATE), o _core grava os blocos
--   e SO ENTAO a LINHA do card (FOR SHARE, ate o fim da transacao, antes de ler origem e enviado_cad): e o que enfileira o 1o Confirmar com a troca de origem e com o Devolver ao Desenvolvimento (os 2 gatilhos leem o CQ
--   e a origem sem chave propria; a linha do card e travada pelo proprio UPDATE). A linha do card depois dos blocos evita o impasse com excluir M.O. e receber_oc_* de revenda (blocos antes de modelos).
--   salvar_cad_completo e salvar_modelo_bom pegam as 2 do Salvar do card (cad:modelo_id, depois a de cada CAD).
-- A recusa desfaz a chamada inteira (nada grava): o retrato e a conferencia vem DEPOIS do que a funcao ja fez.
--
-- DEPENDENCIAS: _salvar_cq_core, _salvar_cad_completo_core, _aplicar_sim_no_modelo_core, _seg_exige_pagina, get_user_tenant_id, is_super_admin e as tabelas citadas. Outro texto das funcoes, ou gatilho de mesmo nome com outra definicao = recusa (nada e mudado).
-- DEPLOY: banco ANTES do site. Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. Sem o site novo nada muda na tela (a tela so passa a travar os campos com a Tarefa 3).
-- TRAVAS / JANELA: CREATE OR REPLACE FUNCTION (catalogo) e 4 CREATE TRIGGER: SHARE ROW EXCLUSIVE em producao_terceirizados, em modelos e em modelo_etiquetas por milissegundos (bloqueia gravacao, nao leitura; a previa usa estas
--   tabelas). lock_timeout 1500ms: 55P03/40P01 = nada mudou, rode de novo. Idempotente: aplicar de novo nao muda nada.
-- VOLTA (LIFO): SITE -> supabase/rollback/20261231999930_exp_trava_etapas_anteriores_down.sql (FREIO: as 7 voltam ao texto de ANTES, os 4 gatilhos e 5 funcoes ficam NEUTROS e inertes, nenhuma trava de tabela)
--   -> os inversos das outras frentes (as guardas deles fixam o texto de ANTES); opcional e em horario calmo: ..._down_drop.sql (DROP TRIGGER x4 + DROP FUNCTION x9).
--   ATENCAO: com a 999930 VIVA os _down da S3b, do Mod T1, da S3c, da 999730 e da B5 (20261103148000) RECUSAM (as 7 funcoes estao no texto novo): o _down desta vem ANTES deles.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public._explosao_check_rev(uuid,integer)
--       ANTES  8ebef8fdeafdc55fcb6d8616cd9b58c7
--       DEPOIS 1bd0939e819ce56b20e0293c0c0fff41
--   public.reverter_corte_tecido(uuid)
--       ANTES  4d396d24df2de754981e39eac12a64ac
--       DEPOIS e9b3a66b51f9577375ae8ea3bfb61e1b
--   public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)
--       ANTES  a8a4e3897521959ed703a3ed3334d2a1
--       DEPOIS 39f735a448ccb699eb45eaa91e7dbeff
--   public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)
--       ANTES  16e639b95b1c66c3d6120a4b951c0256
--       DEPOIS d16a2ec820a573aef6733206c234a98f
--   public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)
--       ANTES  eba98c3bed577eedfdb5aad91a8a9b50
--       DEPOIS 88d3b04bbe4202faa879cbf067e0f06e
--   public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)
--       ANTES  52dea1d74aefeb293904fb22782ed541
--       DEPOIS 938a4ee6b9bf021f3452247481858931
--   public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)
--       ANTES  6c8c12d01dcc19b38c2a81c25c895c45
--       DEPOIS ccb7fcd2da333d659ed5aaa910081c43
--   public.fn_exp_trava_servico()
--       DEPOIS 2d851747dc2690a3ec146203be7ce557
--       NEUTRO 8691626bedca81cf94f26edf42fb9092
--   public.fn_exp_trava_origem()
--       DEPOIS ecdf55da2a3749234a2e73b4a508b6ca
--       NEUTRO 390b298625c9051c7cac20cdb6b81747
--   public.fn_exp_trava_devolucao()
--       DEPOIS 2b31e4aa78a12595ffe26bf3c9dc1e7c
--       NEUTRO 873153c64011cceee12e2af91af18cf9
--   public._exp_trava_exigir(uuid)
--       DEPOIS 2178200d3c0f53ad3a010f10db0e0965
--       NEUTRO 0494e9904fbcca6ffcb07497d0b65d9b
--   public.fn_exp_trava_modelo_etiquetas()
--       DEPOIS a4983f012c4b4240e17c9661ec6bcf92
--       NEUTRO 5556c47548ddb903a69ee9ed1f296cc6
--   public._exp_recebimento_confirmado_origem(uuid,text)
--       DEPOIS 58beddd1940403be95449d803ea38e4c
--   public._exp_recebimento_confirmado(uuid)
--       DEPOIS 65ab9d9c61926309322768c8827fb248
--   public._exp_pre_finalizado(uuid)
--       DEPOIS a4aa46ed1655062c1d5357ce7a7f3939
--   public._exp_explosao_retrato(uuid)
--       DEPOIS 085e667ea022ba1f8eba489db2ad778f
-- =======================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  g record;
BEGIN
  IF to_regclass('public.producao_terceirizados') IS NULL
     OR to_regclass('public.categorias_terceirizado') IS NULL
     OR to_regclass('public.controle_qualidade') IS NULL
     OR to_regclass('public.cad') IS NULL
     OR to_regclass('public.modelos') IS NULL
     OR to_regclass('public.cad_tecidos') IS NULL
     OR to_regclass('public.cad_tecido_variantes') IS NULL
     OR to_regclass('public.cad_aviamentos') IS NULL
     OR to_regclass('public.cad_etiquetas') IS NULL
     OR to_regclass('public.cad_grades') IS NULL
     OR to_regclass('public.modelo_tecidos') IS NULL
     OR to_regclass('public.modelo_tecido_variantes') IS NULL
     OR to_regclass('public.modelo_aviamentos') IS NULL
     OR to_regclass('public.modelo_etiquetas') IS NULL
     OR to_regclass('public.modelo_grades') IS NULL
     OR to_regprocedure('public._salvar_cq_core(uuid,jsonb,jsonb,jsonb,boolean,jsonb)') IS NULL
     OR to_regprocedure('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)') IS NULL
     OR to_regprocedure('public._aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)') IS NULL
     OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public.is_super_admin()') IS NULL THEN
    RAISE EXCEPTION 'exptrava999930_dep: objeto de que a 999930 depende ausente (nada foi mudado)' USING ERRCODE = 'P0001';
  END IF;
  -- as 7 que a ida redefine: o texto de ANTES (esta migration ainda nao rodou) ou o DEPOIS (rodou)
  FOR g IN SELECT * FROM (VALUES
      ('public._explosao_check_rev(uuid,integer)', '8ebef8fdeafdc55fcb6d8616cd9b58c7', '1bd0939e819ce56b20e0293c0c0fff41'),
      ('public.reverter_corte_tecido(uuid)', '4d396d24df2de754981e39eac12a64ac', 'e9b3a66b51f9577375ae8ea3bfb61e1b'),
      ('public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)', 'a8a4e3897521959ed703a3ed3334d2a1', '39f735a448ccb699eb45eaa91e7dbeff'),
      ('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', '16e639b95b1c66c3d6120a4b951c0256', 'd16a2ec820a573aef6733206c234a98f'),
      ('public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', 'eba98c3bed577eedfdb5aad91a8a9b50', '88d3b04bbe4202faa879cbf067e0f06e'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '52dea1d74aefeb293904fb22782ed541', '938a4ee6b9bf021f3452247481858931'),
      ('public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)', '6c8c12d01dcc19b38c2a81c25c895c45', 'ccb7fcd2da333d659ed5aaa910081c43')
    ) AS t(sig, antes, depois) LOOP
    IF to_regprocedure(g.sig) IS NULL THEN
      RAISE EXCEPTION 'exptrava999930_dep: % ausente (nada foi mudado)', g.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(g.sig)));
    IF v NOT IN (g.antes, g.depois) THEN
      RAISE EXCEPTION 'exptrava999930_md5: % com texto inesperado (md5 %) - outra frente mexeu; confira e gere de novo (nada foi mudado)', g.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 5 que o _down deixa neutras: ausentes (primeira vez), no DEPOIS (ida repetida) ou no NEUTRO (ida por cima do _down)
  FOR g IN SELECT * FROM (VALUES
      ('public.fn_exp_trava_servico()', '2d851747dc2690a3ec146203be7ce557', '8691626bedca81cf94f26edf42fb9092'),
      ('public.fn_exp_trava_origem()', 'ecdf55da2a3749234a2e73b4a508b6ca', '390b298625c9051c7cac20cdb6b81747'),
      ('public.fn_exp_trava_devolucao()', '2b31e4aa78a12595ffe26bf3c9dc1e7c', '873153c64011cceee12e2af91af18cf9'),
      ('public._exp_trava_exigir(uuid)', '2178200d3c0f53ad3a010f10db0e0965', '0494e9904fbcca6ffcb07497d0b65d9b'),
      ('public.fn_exp_trava_modelo_etiquetas()', 'a4983f012c4b4240e17c9661ec6bcf92', '5556c47548ddb903a69ee9ed1f296cc6')
    ) AS t(sig, depois, neutro) LOOP
    IF to_regprocedure(g.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(g.sig)));
      IF v NOT IN (g.depois, g.neutro) THEN
        RAISE EXCEPTION 'exptrava999930_md5: % com texto inesperado (md5 %) - outra frente mexeu; confira e gere de novo (nada foi mudado)', g.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- as 4 auxiliares: ausentes ou no DEPOIS
  FOR g IN SELECT * FROM (VALUES
      ('public._exp_recebimento_confirmado_origem(uuid,text)', '58beddd1940403be95449d803ea38e4c'),
      ('public._exp_recebimento_confirmado(uuid)', '65ab9d9c61926309322768c8827fb248'),
      ('public._exp_pre_finalizado(uuid)', 'a4aa46ed1655062c1d5357ce7a7f3939'),
      ('public._exp_explosao_retrato(uuid)', '085e667ea022ba1f8eba489db2ad778f')
    ) AS t(sig, depois) LOOP
    IF to_regprocedure(g.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(g.sig)));
      IF v <> g.depois THEN
        RAISE EXCEPTION 'exptrava999930_md5: % com texto inesperado (md5 %) - outra frente mexeu; confira e gere de novo (nada foi mudado)', g.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- gatilho de mesmo nome (na mesma tabela) so passa se for o desta migration (a mesma funcao e a mesma definicao)
  FOR g IN SELECT * FROM (VALUES
      ('trg_zz_exp_trava_servico', 'producao_terceirizados', 'fn_exp_trava_servico', 'BEFORE INSERT OR DELETE OR UPDATE ON (public\.)?producao_terceirizados FOR EACH ROW EXECUTE FUNCTION (public\.)?fn_exp_trava_servico\(\)$'),
      ('trg_zz_exp_trava_origem', 'modelos', 'fn_exp_trava_origem', 'BEFORE UPDATE OF origem ON (public\.)?modelos FOR EACH ROW WHEN \(\(?old\.origem IS DISTINCT FROM new\.origem\)?\) EXECUTE FUNCTION (public\.)?fn_exp_trava_origem\(\)$'),
      ('trg_zz_exp_trava_devolucao', 'modelos', 'fn_exp_trava_devolucao', 'BEFORE UPDATE OF enviado_cad ON (public\.)?modelos FOR EACH ROW WHEN \(\(?\(?old\.enviado_cad IS TRUE\)? AND \(?new\.enviado_cad IS NOT TRUE\)?\)?\) EXECUTE FUNCTION (public\.)?fn_exp_trava_devolucao\(\)$'),
      ('trg_zz_exp_trava_modelo_etiquetas', 'modelo_etiquetas', 'fn_exp_trava_modelo_etiquetas', 'BEFORE INSERT OR DELETE OR UPDATE ON (public\.)?modelo_etiquetas FOR EACH ROW WHEN \(+(CURRENT_USER|current_user) = ANY \(ARRAY\[''authenticated''::name, ''anon''::name\]\)+ EXECUTE FUNCTION (public\.)?fn_exp_trava_modelo_etiquetas\(\)$')
    ) AS t(nome, tabela, funcao, def) LOOP
    IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || g.tabela) AND t.tgname = g.nome AND NOT t.tgisinternal)
       AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || g.tabela) AND t.tgname = g.nome AND NOT t.tgisinternal
                          AND t.tgfoid = to_regprocedure('public.' || g.funcao || '()') AND t.tgenabled = 'O' AND pg_get_triggerdef(t.oid) ~ g.def) THEN
      RAISE EXCEPTION 'exptrava999930_gat: o gatilho % ja existe em % com outra definicao - outra frente mexeu (nada foi mudado)', g.nome, g.tabela USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- a ACL das 7 redefinidas, para conferir no fim (esta migration nao faz GRANT nem REVOKE nelas)
  PERFORM set_config('app.exp_trava_acl_antes', (SELECT coalesce(jsonb_object_agg(p.oid::regprocedure::text, coalesce(p.proacl::text, '')), '{}'::jsonb)::text FROM pg_proc p WHERE p.oid = ANY (ARRAY[to_regprocedure('public._explosao_check_rev(uuid,integer)'), to_regprocedure('public.reverter_corte_tecido(uuid)'), to_regprocedure('public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)'), to_regprocedure('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'), to_regprocedure('public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)'), to_regprocedure('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)'), to_regprocedure('public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)')])), true);
END
$guarda$;

-- ---------------------------------------------------------------------------------------------- 9 funcoes novas (auxiliares primeiro)
CREATE OR REPLACE FUNCTION public._exp_recebimento_confirmado_origem(_cad_id uuid, _origem text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(_origem, 'interno') NOT IN ('revenda', 'importado')
     AND EXISTS (SELECT 1 FROM public.controle_qualidade q WHERE q.cad_id = _cad_id AND q.status = 'confirmado');
$function$;
REVOKE EXECUTE ON FUNCTION public._exp_recebimento_confirmado_origem(uuid,text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._exp_recebimento_confirmado(_cad_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_achou boolean;
  v_origem text;
BEGIN
  -- a origem vem do card do CAD; CAD que nao existe nao tem recebimento confirmado
  SELECT true, m.origem INTO v_achou, v_origem
    FROM public.cad c LEFT JOIN public.modelos m ON m.id = c.modelo_id
   WHERE c.id = _cad_id;
  IF v_achou IS NOT TRUE THEN
    RETURN false;
  END IF;
  RETURN public._exp_recebimento_confirmado_origem(_cad_id, v_origem);
END
$function$;
REVOKE EXECUTE ON FUNCTION public._exp_recebimento_confirmado(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._exp_pre_finalizado(_cad_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- a mesma definicao da lista da Expedicao: corte enviado, ao menos 1 servico ate a costura ativo e todos finalizados
  SELECT EXISTS (SELECT 1 FROM public.cad c WHERE c.id = _cad_id AND c.enviado_corte IS TRUE)
     AND EXISTS (SELECT 1 FROM public.producao_terceirizados pt LEFT JOIN public.categorias_terceirizado ct ON ct.id = pt.categoria_terceirizado_id
                  WHERE pt.cad_id = _cad_id AND pt.ativo IS DISTINCT FROM false AND COALESCE(ct.etapa, 'ate_costura') = 'ate_costura')
     AND NOT EXISTS (SELECT 1 FROM public.producao_terceirizados pt LEFT JOIN public.categorias_terceirizado ct ON ct.id = pt.categoria_terceirizado_id
                      WHERE pt.cad_id = _cad_id AND pt.ativo IS DISTINCT FROM false AND COALESCE(ct.etapa, 'ate_costura') = 'ate_costura'
                        AND NOT (pt.data_entregue IS NOT NULL AND COALESCE(pt.quantidade_enviada, 0) > 0
                                 AND (COALESCE(pt.quantidade_recebida, 0) > 0 OR COALESCE(pt.quantidade_defeito, 0) > 0)));
$function$;
REVOKE EXECUTE ON FUNCTION public._exp_pre_finalizado(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._exp_explosao_retrato(_modelo_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cad uuid;
BEGIN
  -- retrato so enquanto o recebimento esta confirmado; sem CAD ou sem confirmacao = nulo (nada a comparar)
  SELECT c.id INTO v_cad
    FROM public.cad c
   WHERE c.modelo_id = _modelo_id AND public._exp_recebimento_confirmado(c.id)
   ORDER BY c.id
   LIMIT 1;
  IF v_cad IS NULL THEN
    RETURN NULL;
  END IF;
  -- so as colunas de material e de grade planejada: sem id, sem a Grade Real, sem o que a Explosao grava (separar, enviar, metragem enviada), sem preco.
  -- Cada filha aninha dentro da mae e cada lista sai em ordem pelo proprio conteudo (o Salvar apaga e regrava as linhas, os ids mudam).
  RETURN md5(jsonb_build_object(
    'cad_tecidos', coalesce((SELECT jsonb_agg(s.e ORDER BY s.e) FROM (
        SELECT jsonb_build_object(
                 'artigo_id', t.artigo_id, 'numero', t.numero, 'tipo', t.tipo,
                 'consumo_cad', trim_scale(t.consumo_cad), 'loss_percent_cad', trim_scale(t.loss_percent_cad), 'tamanho_folha', trim_scale(t.tamanho_folha),
                 'variantes', coalesce((SELECT jsonb_agg(w.e ORDER BY w.e) FROM (
                     SELECT jsonb_build_object('variante_tecido_id', v.variante_tecido_id, 'ordem', v.ordem, 'quantidade_folhas', v.quantidade_folhas,
                                               'metragem_planejada', trim_scale(v.metragem_planejada), 'multiplicador', trim_scale(v.multiplicador)) AS e
                       FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = t.id) w), '[]'::jsonb)) AS e
          FROM public.cad_tecidos t WHERE t.cad_id = v_cad) s), '[]'::jsonb),
    'cad_aviamentos', coalesce((SELECT jsonb_agg(s.e ORDER BY s.e) FROM (
        SELECT jsonb_build_object('aviamento_id', a.aviamento_id, 'variante_aviamento_id', a.variante_aviamento_id, 'numero', a.numero, 'consumo', trim_scale(a.consumo)) AS e
          FROM public.cad_aviamentos a WHERE a.cad_id = v_cad) s), '[]'::jsonb),
    'cad_etiquetas', coalesce((SELECT jsonb_agg(s.e ORDER BY s.e) FROM (
        SELECT jsonb_build_object('etiqueta_id', x.etiqueta_id, 'cor_id', x.cor_id, 'consumo', trim_scale(x.consumo), 'quantidade_planejada', trim_scale(x.quantidade_planejada)) AS e
          FROM public.cad_etiquetas x WHERE x.cad_id = v_cad) s), '[]'::jsonb),
    'cad_grades', coalesce((SELECT jsonb_agg(s.e ORDER BY s.e) FROM (
        SELECT jsonb_build_object('variante_numero', g.variante_numero, 'grades_planejadas', g.grades_planejadas, 'grade_total_planejada', g.grade_total_planejada) AS e
          FROM public.cad_grades g WHERE g.cad_id = v_cad) s), '[]'::jsonb),
    'modelo_tecidos', coalesce((SELECT jsonb_agg(s.e ORDER BY s.e) FROM (
        SELECT jsonb_build_object(
                 'artigo_id', t.artigo_id, 'numero', t.numero, 'tipo', t.tipo, 'consumo', trim_scale(t.consumo), 'loss_percent', trim_scale(t.loss_percent),
                 'variantes', coalesce((SELECT jsonb_agg(w.e ORDER BY w.e) FROM (
                     SELECT jsonb_build_object('variante_tecido_id', v.variante_tecido_id, 'ordem', v.ordem, 'multiplicador', trim_scale(v.multiplicador)) AS e
                       FROM public.modelo_tecido_variantes v WHERE v.modelo_tecido_id = t.id) w), '[]'::jsonb)) AS e
          FROM public.modelo_tecidos t WHERE t.modelo_id = _modelo_id) s), '[]'::jsonb),
    'modelo_aviamentos', coalesce((SELECT jsonb_agg(s.e ORDER BY s.e) FROM (
        SELECT jsonb_build_object('aviamento_id', a.aviamento_id, 'variante_aviamento_id', a.variante_aviamento_id, 'numero', a.numero,
                                  'consumo', trim_scale(a.consumo), 'loss_percent', trim_scale(a.loss_percent)) AS e
          FROM public.modelo_aviamentos a WHERE a.modelo_id = _modelo_id) s), '[]'::jsonb),
    'modelo_etiquetas', coalesce((SELECT jsonb_agg(s.e ORDER BY s.e) FROM (
        SELECT jsonb_build_object('etiqueta_id', x.etiqueta_id, 'cor_id', x.cor_id, 'numero', x.numero,
                                  'consumo', trim_scale(x.consumo), 'loss_percent', trim_scale(x.loss_percent)) AS e
          FROM public.modelo_etiquetas x WHERE x.modelo_id = _modelo_id) s), '[]'::jsonb),
    'modelo_grades', coalesce((SELECT jsonb_agg(s.e ORDER BY s.e) FROM (
        SELECT jsonb_build_object('variante_numero', g.variante_numero, 'grades', g.grades, 'grade_total', g.grade_total) AS e
          FROM public.modelo_grades g WHERE g.modelo_id = _modelo_id) s), '[]'::jsonb)
  )::text);
END
$function$;
REVOKE EXECUTE ON FUNCTION public._exp_explosao_retrato(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_exp_trava_servico()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_conta_antes boolean := false;
  v_conta_depois boolean := false;
  v_marca boolean := coalesce(current_setting('app.exp_trava_expedicao', true), '') = '1';
BEGIN
  -- a linha CONTA se esta ativa e a categoria nao e pos costura (categoria nula = ate a costura, como a lista da Expedicao)
  IF TG_OP <> 'INSERT' THEN
    v_conta_antes := OLD.ativo IS TRUE AND coalesce((SELECT ct.etapa FROM public.categorias_terceirizado ct WHERE ct.id = OLD.categoria_terceirizado_id), 'ate_costura') <> 'pos_costura';
  END IF;
  IF TG_OP <> 'DELETE' THEN
    v_conta_depois := NEW.ativo IS TRUE AND coalesce((SELECT ct.etapa FROM public.categorias_terceirizado ct WHERE ct.id = NEW.categoria_terceirizado_id), 'ate_costura') <> 'pos_costura';
  END IF;
  IF NOT v_conta_antes AND NOT v_conta_depois THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF public._exp_recebimento_confirmado(NEW.cad_id) THEN
      RAISE EXCEPTION 'exp_recebimento_confirmado: desmarque a confirmacao na Expedicao antes de mudar' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF public._exp_recebimento_confirmado(OLD.cad_id) THEN
      RAISE EXCEPTION 'exp_recebimento_confirmado: desmarque a confirmacao na Expedicao antes de mudar' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;

  -- UPDATE: o CAD de antes ou o de depois com o recebimento confirmado
  IF NOT (public._exp_recebimento_confirmado(OLD.cad_id) OR public._exp_recebimento_confirmado(NEW.cad_id)) THEN
    RETURN NEW;
  END IF;
  -- colunas TRAVADAS, comparadas por valor (o Salvar dos servicos regrava todas a cada vez), depois de normalizar nulo.
  -- A grade por tamanho so vale com o bloco destrinchado. Com a marca da Expedicao ligada (so o Salvar dela liga), a grade por tamanho e as 3 quantidades saem da lista.
  IF OLD.cad_id IS DISTINCT FROM NEW.cad_id
     OR OLD.categoria_terceirizado_id IS DISTINCT FROM NEW.categoria_terceirizado_id
     OR OLD.ativo IS DISTINCT FROM NEW.ativo
     OR coalesce(OLD.detalhado, false) IS DISTINCT FROM coalesce(NEW.detalhado, false)
     OR OLD.data_enviado IS DISTINCT FROM NEW.data_enviado
     OR OLD.data_prevista IS DISTINCT FROM NEW.data_prevista
     OR OLD.data_entregue IS DISTINCT FROM NEW.data_entregue
     OR (NOT v_marca AND (
           coalesce(OLD.quantidade_enviada, 0) IS DISTINCT FROM coalesce(NEW.quantidade_enviada, 0)
        OR coalesce(OLD.quantidade_recebida, 0) IS DISTINCT FROM coalesce(NEW.quantidade_recebida, 0)
        OR coalesce(OLD.quantidade_defeito, 0) IS DISTINCT FROM coalesce(NEW.quantidade_defeito, 0)
        OR CASE WHEN coalesce(OLD.detalhado, false) THEN coalesce(OLD.grade_detalhe, '{}'::jsonb) ELSE '{}'::jsonb END IS DISTINCT FROM CASE WHEN coalesce(NEW.detalhado, false) THEN coalesce(NEW.grade_detalhe, '{}'::jsonb) ELSE '{}'::jsonb END)) THEN
    RAISE EXCEPTION 'exp_recebimento_confirmado: desmarque a confirmacao na Expedicao antes de mudar' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$function$;
REVOKE EXECUTE ON FUNCTION public.fn_exp_trava_servico() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_exp_trava_origem()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- origem CONGELADA com o recebimento confirmado, em qualquer origem e em qualquer direcao (le a confirmacao direto, sem olhar a origem)
  IF EXISTS (SELECT 1 FROM public.controle_qualidade q JOIN public.cad c ON c.id = q.cad_id WHERE c.modelo_id = NEW.id AND q.status = 'confirmado') THEN
    RAISE EXCEPTION 'exp_recebimento_confirmado: desmarque a confirmacao na Expedicao antes de mudar' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$function$;
REVOKE EXECUTE ON FUNCTION public.fn_exp_trava_origem() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_exp_trava_devolucao()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cad uuid;
BEGIN
  -- "Devolver ao Desenvolvimento" so depois de desmarcar a confirmacao (so produto interno; a exclusao do CAD apaga o CAD antes e passa)
  FOR v_cad IN SELECT c.id FROM public.cad c WHERE c.modelo_id = OLD.id LOOP
    IF public._exp_recebimento_confirmado_origem(v_cad, OLD.origem) THEN
      RAISE EXCEPTION 'exp_recebimento_confirmado: desmarque a confirmacao na Expedicao antes de mudar' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END
$function$;
REVOKE EXECUTE ON FUNCTION public.fn_exp_trava_devolucao() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._exp_trava_exigir(_cad_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- so o CAD da loja de quem chama (ou o super admin) acusa: CAD de outra loja ou inexistente volta calado, a funcao que chamou da o erro dela
  IF EXISTS (SELECT 1 FROM public.cad c WHERE c.id = _cad_id AND (c.tenant_id = public.get_user_tenant_id() OR public.is_super_admin()))
     AND public._exp_recebimento_confirmado(_cad_id) THEN
    RAISE EXCEPTION 'exp_recebimento_confirmado: desmarque a confirmacao na Expedicao antes de mudar' USING ERRCODE = 'P0001';
  END IF;
END
$function$;
REVOKE EXECUTE ON FUNCTION public._exp_trava_exigir(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_exp_trava_modelo_etiquetas()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_modelos uuid[];
BEGIN
  -- so a gravacao DIRETA de quem esta logado pela API chega aqui (o WHEN do gatilho): funcao do banco, servidor e CASCADE de FK nao disparam.
  -- UPDATE que muda so o custo (ou nada) fica livre: so entram o card, o insumo, a cor, o numero, o consumo e a perda
  IF TG_OP = 'UPDATE' THEN
    IF NEW.modelo_id IS NOT DISTINCT FROM OLD.modelo_id
       AND NEW.etiqueta_id IS NOT DISTINCT FROM OLD.etiqueta_id
       AND NEW.cor_id IS NOT DISTINCT FROM OLD.cor_id
       AND NEW.numero IS NOT DISTINCT FROM OLD.numero
       AND NEW.consumo IS NOT DISTINCT FROM OLD.consumo
       AND NEW.loss_percent IS NOT DISTINCT FROM OLD.loss_percent THEN
      RETURN NEW;
    END IF;
    v_modelos := ARRAY[OLD.modelo_id, NEW.modelo_id];
  ELSIF TG_OP = 'INSERT' THEN
    v_modelos := ARRAY[NEW.modelo_id];
  ELSE
    v_modelos := ARRAY[OLD.modelo_id];
  END IF;
  -- o card de antes e o de depois (trocar a linha de card toca os dois); so o CAD da loja de quem chama acusa, como na trava da Explosao
  PERFORM public._exp_trava_exigir(c.id) FROM public.cad c WHERE c.modelo_id = ANY (v_modelos) ORDER BY c.id;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$function$;
REVOKE EXECUTE ON FUNCTION public.fn_exp_trava_modelo_etiquetas() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------------------------- 7 funcoes redefinidas (texto vivo + gancho)
CREATE OR REPLACE FUNCTION public._explosao_check_rev(_cad_id uuid, _rev_base integer)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
DECLARE v_rev int;
BEGIN
  -- [exp trava] recebimento confirmado: a Explosao nao muda sem desmarcar a confirmacao (vem antes de tudo, com ou sem versao)
  PERFORM public._exp_trava_exigir(_cad_id);
  IF _rev_base IS NULL THEN RETURN; END IF;
  SELECT rev INTO v_rev FROM public.cad WHERE id = _cad_id FOR UPDATE;
  IF v_rev IS DISTINCT FROM _rev_base THEN
    RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE='P0409';
  END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.reverter_corte_tecido(_cad_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_terceirizados OU producao_explosao.
  PERFORM public._seg_exige_pagina('producao_terceirizados', 'producao_explosao');
  -- [exp trava] recebimento confirmado: so desmarcando a confirmacao na Expedicao (vale tambem para produto sem servico)
  PERFORM public._exp_trava_exigir(_cad_id);
  PERFORM public._reverter_corte_tecido_core(_cad_id);
END $function$;

CREATE OR REPLACE FUNCTION public.salvar_cq(_cad_id uuid, _cq jsonb, _variantes jsonb, _reais jsonb, _confirmar boolean DEFAULT false, _rev_base jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_era_confirmado boolean := false;
  v_marca text;
  v_ret jsonb;
BEGIN
  IF NOT public.tenant_module_enabled('producao') THEN RAISE EXCEPTION 'Módulo producao não habilitado para esta loja' USING ERRCODE='42501'; END IF;
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_cq.
  PERFORM public._seg_exige_pagina('producao_cq');
  -- [exp trava] 1) as travas so de quem e da loja do CAD, na ordem unica CAD -> linha do CQ -> blocos (o _core) -> linha do card (a ordem dos servicos): a chave do CAD enfileira o Confirmar e o Salvar dos servicos;
  -- a linha do CQ (o _core a pega de novo) enfileira o Confirmar com um Desmarcar que corre junto
  IF EXISTS (SELECT 1 FROM public.cad c WHERE c.id = _cad_id AND (c.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())) THEN
    PERFORM pg_advisory_xact_lock(hashtext(_cad_id::text));
    PERFORM 1 FROM public.controle_qualidade q WHERE q.cad_id = _cad_id FOR UPDATE;
    -- 2) ja estava confirmado? (lido DEPOIS das travas: um Desmarcar que corre junto ja terminou)
    v_era_confirmado := EXISTS (SELECT 1 FROM public.controle_qualidade q WHERE q.cad_id = _cad_id AND q.status = 'confirmado');
  END IF;
  -- 3) marca de sessao: so enquanto o Salvar da Expedicao grava o recebimento no bloco-fonte dos servicos
  v_marca := current_setting('app.exp_trava_expedicao', true);
  PERFORM set_config('app.exp_trava_expedicao', '1', true);
  v_ret := public._salvar_cq_core(_cad_id, _cq, _variantes, _reais, _confirmar, _rev_base);
  PERFORM set_config('app.exp_trava_expedicao', coalesce(v_marca, ''), true);
  -- a linha do card, DEPOIS dos blocos (a ordem dos servicos) e antes de ler origem e enviado_cad: FOR SHARE vale ate o fim da transacao e enfileira o Confirmar com a troca de origem e com o Devolver ao Desenvolvimento
  -- (os 2 gatilhos leem o CQ sem chave propria; o UPDATE do card ja trava a linha dele): quem chega depois reavalia com o estado ja gravado pelo outro
  PERFORM 1 FROM public.modelos m JOIN public.cad c ON c.modelo_id = m.id WHERE c.id = _cad_id AND (c.tenant_id = public.get_user_tenant_id() OR public.is_super_admin()) FOR SHARE OF m;
  -- 4) so a PASSAGEM para confirmado exige o card enviado ao corte, o corte enviado e os servicos ate a costura finalizados (depois do _core: ele grava recebida e defeito neste mesmo Salvar).
  -- A origem e o enviado_cad sao lidos aqui, com a linha do card travada acima. Nada grava: a transacao volta.
  IF _confirmar AND NOT v_era_confirmado AND public._exp_recebimento_confirmado(_cad_id) THEN
    IF NOT EXISTS (SELECT 1 FROM public.modelos m JOIN public.cad c ON c.modelo_id = m.id WHERE c.id = _cad_id AND m.enviado_cad IS TRUE) THEN
      RAISE EXCEPTION 'exp_pre_nao_finalizado: o produto voltou ao Desenvolvimento; envie-o de novo antes de confirmar o recebimento' USING ERRCODE = 'P0001';
    END IF;
    IF NOT public._exp_pre_finalizado(_cad_id) THEN
      RAISE EXCEPTION 'exp_pre_nao_finalizado: finalize os servicos ate a costura e envie o corte antes de confirmar o recebimento' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN v_ret;
END $function$;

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
  v_exp_antes text;     -- [exp trava] retrato do material e da grade de antes (nulo = recebimento nao confirmado)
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
  -- [exp trava] com o recebimento confirmado, o Salvar so passa se o material e a grade (da Explosao e do proprio card) ficarem como estao
  v_exp_antes := public._exp_explosao_retrato(_modelo_id);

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

  -- [exp trava] a recusa desfaz a chamada inteira
  IF v_exp_antes IS NOT NULL AND v_exp_antes IS DISTINCT FROM public._exp_explosao_retrato(_modelo_id) THEN
    RAISE EXCEPTION 'exp_recebimento_confirmado: desmarque a confirmacao na Expedicao antes de mudar' USING ERRCODE = 'P0001';
  END IF;

  RETURN jsonb_build_object('modelo_id', _modelo_id, 'rev', v_rev, 'revisao_marcada', COALESCE(v_marcadas, '{}'::jsonb));
END
$function$;

CREATE OR REPLACE FUNCTION public.salvar_cad_completo(_modelo_id uuid, _tecidos jsonb, _grades jsonb, _aviamentos jsonb, _etiquetas jsonb, _proporcoes jsonb, _observacoes_molde text, _data_previsao_corte date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_exp_antes text;
  v_cad uuid;
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501'; END IF;
  -- [seg s3c] permissao de PAGINA no servidor (Reforco de seguranca S3c, P-231 = D2 A): exige EDITAR criacao_desenvolvimento.
  PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
  -- [exp trava] so o card da loja de quem chama (ou o super admin) toma as chaves e tira o retrato; as mesmas 2 chaves e na mesma ordem do Salvar do card (card, depois CAD)
  IF EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())) THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
    PERFORM pg_advisory_xact_lock(hashtext(c.id::text)) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;
    v_exp_antes := public._exp_explosao_retrato(_modelo_id);
  END IF;
  v_cad := public._salvar_cad_completo_core(_modelo_id, _tecidos, _grades, _aviamentos, _etiquetas, _proporcoes, _observacoes_molde, _data_previsao_corte);
  IF v_exp_antes IS NOT NULL AND v_exp_antes IS DISTINCT FROM public._exp_explosao_retrato(_modelo_id) THEN
    RAISE EXCEPTION 'exp_recebimento_confirmado: desmarque a confirmacao na Expedicao antes de mudar' USING ERRCODE = 'P0001';
  END IF;
  RETURN v_cad;
END $function$;

CREATE OR REPLACE FUNCTION public.salvar_modelo_bom(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_obrig jsonb := '{}'::jsonb;
  v_exp_antes text;  -- [exp trava] retrato do material e da grade de antes (nulo = recebimento nao confirmado)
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
    -- [exp trava] a chave de cada CAD do card (a mesma do Salvar do card e do Confirmar) e o retrato do material e da grade de antes: com o recebimento confirmado, esta gravacao so passa se nada mudar
    PERFORM pg_advisory_xact_lock(hashtext(c.id::text)) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;
    v_exp_antes := public._exp_explosao_retrato(_modelo_id);
    IF EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
       OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id)
       OR EXISTS (SELECT 1 FROM public.modelo_grades WHERE modelo_id = _modelo_id)
       OR NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.obrig_criacao_ate > now() AND m.obrig_criacao_por = auth.uid()) THEN
      v_obrig := public._obrig_antes(ARRAY[_modelo_id]);
    END IF;
  END IF;
  PERFORM public._salvar_modelo_bom_core(_modelo_id, _tecidos, _aviamentos, _grades, _rev_base);
  -- [exp trava] a recusa desfaz a chamada inteira
  IF v_exp_antes IS NOT NULL AND v_exp_antes IS DISTINCT FROM public._exp_explosao_retrato(_modelo_id) THEN
    RAISE EXCEPTION 'exp_recebimento_confirmado: desmarque a confirmacao na Expedicao antes de mudar' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._obrig_depois(v_obrig);
END $function$;

CREATE OR REPLACE FUNCTION public.aplicar_simulacao_modelo(_modelo_id uuid, _oc_id uuid, _variantes jsonb, _grade jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.tenant_module_enabled('otb') THEN
    RAISE EXCEPTION 'Módulo otb não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('otb');  -- [backend B5 / P-258 A] gravar o OTB exige EDITAR a pagina OTB
  -- [exp trava] recebimento confirmado: a simulacao troca o tecido e a grade do card, entao so passa desmarcando a confirmacao na Expedicao. So o card da loja de quem chama (ou o super admin) entra:
  -- as mesmas 2 chaves e na mesma ordem do Salvar do card (card, depois cada CAD), para o Confirmar que corre junto esperar aqui e reavaliar
  IF EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())) THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
    PERFORM pg_advisory_xact_lock(hashtext(c.id::text)) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;
    PERFORM public._exp_trava_exigir(c.id) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;
  END IF;
  IF (SELECT status_desenvolvimento FROM public.modelos WHERE id = _modelo_id) = 'aprovado' THEN
    RAISE EXCEPTION 'Modelo aprovado — não é possível sobrescrever pela simulação.' USING ERRCODE = '42501';
  END IF;
  PERFORM public._aplicar_sim_no_modelo_core(_modelo_id, _oc_id, _variantes, _grade);
END;
$function$;

-- ---------------------------------------------------------------------------------------------- 4 gatilhos (idempotentes)
DO $gatilhos$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.producao_terceirizados'::regclass AND t.tgname = 'trg_zz_exp_trava_servico' AND NOT t.tgisinternal) THEN
    EXECUTE 'CREATE TRIGGER trg_zz_exp_trava_servico BEFORE INSERT OR UPDATE OR DELETE ON public.producao_terceirizados FOR EACH ROW EXECUTE FUNCTION public.fn_exp_trava_servico()';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.modelos'::regclass AND t.tgname = 'trg_zz_exp_trava_origem' AND NOT t.tgisinternal) THEN
    EXECUTE 'CREATE TRIGGER trg_zz_exp_trava_origem BEFORE UPDATE OF origem ON public.modelos FOR EACH ROW WHEN (OLD.origem IS DISTINCT FROM NEW.origem) EXECUTE FUNCTION public.fn_exp_trava_origem()';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.modelos'::regclass AND t.tgname = 'trg_zz_exp_trava_devolucao' AND NOT t.tgisinternal) THEN
    EXECUTE 'CREATE TRIGGER trg_zz_exp_trava_devolucao BEFORE UPDATE OF enviado_cad ON public.modelos FOR EACH ROW WHEN (OLD.enviado_cad IS TRUE AND NEW.enviado_cad IS NOT TRUE) EXECUTE FUNCTION public.fn_exp_trava_devolucao()';
  END IF;
  -- so a gravacao direta de quem esta logado: o criterio mora no WHEN (dentro da funcao DEFINER, current_user seria o dono)
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.modelo_etiquetas'::regclass AND t.tgname = 'trg_zz_exp_trava_modelo_etiquetas' AND NOT t.tgisinternal) THEN
    EXECUTE 'CREATE TRIGGER trg_zz_exp_trava_modelo_etiquetas BEFORE INSERT OR UPDATE OR DELETE ON public.modelo_etiquetas FOR EACH ROW WHEN (current_user IN (''authenticated'', ''anon'')) EXECUTE FUNCTION public.fn_exp_trava_modelo_etiquetas()';
  END IF;
END
$gatilhos$;

-- ---------------------------------------------------------------------------------------------- pos-condicoes
DO $pos$
DECLARE
  g record;
  v_antes jsonb := coalesce(nullif(current_setting('app.exp_trava_acl_antes', true), ''), '{}')::jsonb;
BEGIN
  FOR g IN SELECT * FROM (VALUES
      ('public._explosao_check_rev(uuid,integer)', '1bd0939e819ce56b20e0293c0c0fff41'),
      ('public.reverter_corte_tecido(uuid)', 'e9b3a66b51f9577375ae8ea3bfb61e1b'),
      ('public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)', '39f735a448ccb699eb45eaa91e7dbeff'),
      ('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'd16a2ec820a573aef6733206c234a98f'),
      ('public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', '88d3b04bbe4202faa879cbf067e0f06e'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '938a4ee6b9bf021f3452247481858931'),
      ('public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)', 'ccb7fcd2da333d659ed5aaa910081c43'),
      ('public.fn_exp_trava_servico()', '2d851747dc2690a3ec146203be7ce557'),
      ('public.fn_exp_trava_origem()', 'ecdf55da2a3749234a2e73b4a508b6ca'),
      ('public.fn_exp_trava_devolucao()', '2b31e4aa78a12595ffe26bf3c9dc1e7c'),
      ('public._exp_trava_exigir(uuid)', '2178200d3c0f53ad3a010f10db0e0965'),
      ('public.fn_exp_trava_modelo_etiquetas()', 'a4983f012c4b4240e17c9661ec6bcf92'),
      ('public._exp_recebimento_confirmado_origem(uuid,text)', '58beddd1940403be95449d803ea38e4c'),
      ('public._exp_recebimento_confirmado(uuid)', '65ab9d9c61926309322768c8827fb248'),
      ('public._exp_pre_finalizado(uuid)', 'a4aa46ed1655062c1d5357ce7a7f3939'),
      ('public._exp_explosao_retrato(uuid)', '085e667ea022ba1f8eba489db2ad778f')
    ) AS t(sig, depois) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(g.sig))) IS DISTINCT FROM g.depois THEN
      RAISE EXCEPTION 'exptrava999930_pos: % nao ficou no texto esperado', g.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- ACL das 7 redefinidas: a mesma de antes
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = ANY (ARRAY[to_regprocedure('public._explosao_check_rev(uuid,integer)'), to_regprocedure('public.reverter_corte_tecido(uuid)'), to_regprocedure('public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)'), to_regprocedure('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'), to_regprocedure('public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)'), to_regprocedure('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)'), to_regprocedure('public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)')])
                AND coalesce(p.proacl::text, '') IS DISTINCT FROM coalesce(v_antes ->> (p.oid::regprocedure::text), '#sem-snapshot#')) THEN
    RAISE EXCEPTION 'exptrava999930_pos: a ACL de uma das 7 funcoes redefinidas mudou' USING ERRCODE = 'P0001';
  END IF;
  -- as 9 novas: nem PUBLIC, nem anon, nem authenticated
  FOR g IN SELECT * FROM (VALUES
      ('public.fn_exp_trava_servico()'),
      ('public.fn_exp_trava_origem()'),
      ('public.fn_exp_trava_devolucao()'),
      ('public._exp_trava_exigir(uuid)'),
      ('public.fn_exp_trava_modelo_etiquetas()'),
      ('public._exp_recebimento_confirmado_origem(uuid,text)'),
      ('public._exp_recebimento_confirmado(uuid)'),
      ('public._exp_pre_finalizado(uuid)'),
      ('public._exp_explosao_retrato(uuid)')
    ) AS t(sig) LOOP
    IF has_function_privilege('anon', g.sig, 'EXECUTE') OR has_function_privilege('authenticated', g.sig, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure(g.sig) AND a.grantee = 0) THEN
      RAISE EXCEPTION 'exptrava999930_pos: % com EXECUTE aberto', g.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- os 4 gatilhos de pe e ligados
  IF (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgenabled = 'O'
        AND ((t.tgrelid = 'public.producao_terceirizados'::regclass AND t.tgname = 'trg_zz_exp_trava_servico')
          OR (t.tgrelid = 'public.modelos'::regclass AND t.tgname IN ('trg_zz_exp_trava_origem', 'trg_zz_exp_trava_devolucao'))
          OR (t.tgrelid = 'public.modelo_etiquetas'::regclass AND t.tgname = 'trg_zz_exp_trava_modelo_etiquetas'))) <> 4 THEN
    RAISE EXCEPTION 'exptrava999930_pos: os 4 gatilhos nao estao de pe' USING ERRCODE = 'P0001';
  END IF;
  -- o do modelo_etiquetas SO para quem grava como authenticated ou anon (sem o WHEN a funcao DEFINER barraria tambem as funcoes do banco que gravam o Salvar do card)
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.modelo_etiquetas'::regclass AND t.tgname = 'trg_zz_exp_trava_modelo_etiquetas' AND NOT t.tgisinternal
                    AND t.tgfoid = to_regprocedure('public.fn_exp_trava_modelo_etiquetas()')
                    AND pg_get_triggerdef(t.oid) ~ 'BEFORE INSERT OR DELETE OR UPDATE ON (public\.)?modelo_etiquetas FOR EACH ROW WHEN \(+(CURRENT_USER|current_user) = ANY \(ARRAY\[''authenticated''::name, ''anon''::name\]\)+ EXECUTE FUNCTION (public\.)?fn_exp_trava_modelo_etiquetas\(\)$') THEN
    RAISE EXCEPTION 'exptrava999930_pos: o gatilho de modelo_etiquetas nao tem o WHEN esperado' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
