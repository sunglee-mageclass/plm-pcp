-- Inverso de supabase/migrations/20261231998000_obrig_envio.sql: devolve as 3 RPCs ao texto de ANTES (enviar_modelo_para_cad 55a928b741d40435535382ed9e03a5ec, salvar_explosao 220e8dc770609975faa51f15d21a226b, baixar_estoque_tecido_corte dda4d222f3117ee89d33b27215aeecb1).
-- As 4 funcoes novas (os 3 helpers e a enviar_explosao_pcp) FICAM, inertes: com o texto antigo de salvar_explosao a enviar_explosao_pcp so repassa a chamada (a marca da transacao deixa de ser lida). O ACL fica.
-- Idempotente: aceita o texto DEPOIS da 998000 ou o ANTES (2x = no-op); outro texto = P0001 obrig998_down, nada muda. Sem a ida aplicada, nao cria nada.
-- ORDEM (LIFO): este _down vem ANTES do _down da 700000 (a guarda dele exige o texto da 700000 nas duas da Explosao) e antes do _down do 'Modularidade' que fixa o md5 do wrapper do envio.
-- DROP de verdade das 4 (opcional, depois): ..._down_drop.sql.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public.enviar_modelo_para_cad(uuid,text,text)', '55a928b741d40435535382ed9e03a5ec', '96834db1d2ccac4afe2e12443a5671a7'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', '220e8dc770609975faa51f15d21a226b', '6f1fd43c1d407792a22af9fb28d84638'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', 'dda4d222f3117ee89d33b27215aeecb1', '069cc4b03649e97e20bd7024d75aff33')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
        RAISE EXCEPTION 'obrig998_down: % com texto inesperado (md5 %) - outra mudanca por cima; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- enviar_modelo_para_cad: volta ao texto de antes (so se esta no DEPOIS; no ANTES nao ha o que fazer)
DO $restaura$
BEGIN
  IF to_regprocedure('public.enviar_modelo_para_cad(uuid,text,text)') IS NULL THEN
    RAISE NOTICE 'obrig998_down: enviar_modelo_para_cad nao existe - nada a fazer';
  ELSIF md5(pg_get_functiondef(to_regprocedure('public.enviar_modelo_para_cad(uuid,text,text)'))) = '96834db1d2ccac4afe2e12443a5671a7' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.enviar_modelo_para_cad(_modelo_id uuid, _observacoes_tecnicas text DEFAULT NULL::text, _ficha_medida_url text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501'; END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3c] permissao de PAGINA no servidor (Reforco de seguranca S3c, P-231 = D2 A): exige EDITAR criacao_desenvolvimento.
  PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
  RETURN public._enviar_modelo_para_cad_core(_modelo_id, _observacoes_tecnicas, _ficha_medida_url);
END $fn$
;
$sql$;
  END IF;
  IF to_regprocedure('public.enviar_modelo_para_cad(uuid,text,text)') IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure('public.enviar_modelo_para_cad(uuid,text,text)'))) IS DISTINCT FROM '55a928b741d40435535382ed9e03a5ec' THEN
    RAISE EXCEPTION 'obrig998_down: enviar_modelo_para_cad nao voltou ao texto de antes' USING ERRCODE = 'P0001';
  END IF;
END
$restaura$;

-- salvar_explosao: volta ao texto de antes (so se esta no DEPOIS; no ANTES nao ha o que fazer)
DO $restaura$
BEGIN
  IF to_regprocedure('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)') IS NULL THEN
    RAISE NOTICE 'obrig998_down: salvar_explosao nao existe - nada a fazer';
  ELSIF md5(pg_get_functiondef(to_regprocedure('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)'))) = '6f1fd43c1d407792a22af9fb28d84638' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.salvar_explosao(_cad_id uuid, _variantes jsonb DEFAULT '[]'::jsonb, _aviamentos jsonb DEFAULT '[]'::jsonb, _etiquetas jsonb DEFAULT '[]'::jsonb, _rev_base integer DEFAULT NULL::integer, _enviar boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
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
  IF v_env0 OR coalesce(_enviar, false) THEN
    PERFORM pg_advisory_xact_lock(hashtext('corte_tenant:' || v_tenant::text));  -- a mesma chave do _baixar_estoque_tecido_corte_core (reentrante: o core a pede de novo sem travar)
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);  -- UMA vez, rev real
  IF _rev_base IS NULL THEN
    -- (700000 M-3) sem versao a linha do produto NAO era trancada: o envio de outra pessoa que terminasse depois da leitura abaixo deixaria este Salvar gravar quantidade sem refazer a baixa. Tranca a linha tambem sem versao
    -- (a mesma posicao da trava com versao: corte da loja -> linha do produto; este Salvar nao pega a chave do card nem a do CAD, entao nunca pede uma chave segurando a linha).
    PERFORM 1 FROM public.cad k WHERE k.id = _cad_id FOR UPDATE;
  END IF;
  -- leitura que vale (com a linha do produto trancada): se entre a 1a leitura e a trava outro envio marcou o produto como enviado, esta chamada nao tem a trava do corte da loja - refaz.
  v_env := coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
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
END; $fn$
;
$sql$;
  END IF;
  IF to_regprocedure('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)') IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)'))) IS DISTINCT FROM '220e8dc770609975faa51f15d21a226b' THEN
    RAISE EXCEPTION 'obrig998_down: salvar_explosao nao voltou ao texto de antes' USING ERRCODE = 'P0001';
  END IF;
END
$restaura$;

-- baixar_estoque_tecido_corte: volta ao texto de antes (so se esta no DEPOIS; no ANTES nao ha o que fazer)
DO $restaura$
BEGIN
  IF to_regprocedure('public.baixar_estoque_tecido_corte(uuid,integer)') IS NULL THEN
    RAISE NOTICE 'obrig998_down: baixar_estoque_tecido_corte nao existe - nada a fazer';
  ELSIF md5(pg_get_functiondef(to_regprocedure('public.baixar_estoque_tecido_corte(uuid,integer)'))) = '069cc4b03649e97e20bd7024d75aff33' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.baixar_estoque_tecido_corte(_cad_id uuid, _rev_base integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE v_r jsonb; v_tenant uuid; v_env boolean; v_antes jsonb; v_cor0 jsonb;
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
  SELECT k.tenant_id INTO v_tenant FROM public.cad k WHERE k.id = _cad_id;
  IF v_tenant IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('corte_tenant:' || v_tenant::text));
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);
  v_env := coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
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
END $fn$
;
$sql$;
  END IF;
  IF to_regprocedure('public.baixar_estoque_tecido_corte(uuid,integer)') IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure('public.baixar_estoque_tecido_corte(uuid,integer)'))) IS DISTINCT FROM 'dda4d222f3117ee89d33b27215aeecb1' THEN
    RAISE EXCEPTION 'obrig998_down: baixar_estoque_tecido_corte nao voltou ao texto de antes' USING ERRCODE = 'P0001';
  END IF;
END
$restaura$;

COMMIT;
