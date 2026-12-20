-- Auditoria global (Deploy B, Task 3, parte 2 de 2): as ACOES gravadas pela PROPRIA funcao (as que o gatilho de campo nao enxerga ou enxergaria em pedacos). Troca EXATA de texto de 19 funcoes + 7 auxiliares NOVAS.
--   set_user_permissions  - apaga e regrava as linhas do usuario: o gatilho de user_permissions fica calado SO ali dentro (app.audit_silencio) e a funcao grava UM registro CRITICO `editou`
--                           "Alterou permissoes de <nome>: +N, -M[, ~K]" com {pagina:{de,para}} (de 'sem acesso' | 'ver' | 'editar' | 'ver e editar'). Sem mudanca = sem registro. Falha ao registrar = a funcao inteira volta.
--   salvar_papel          - idem para papeis + papel_permissoes: UM registro CRITICO `criou`/`editou` (entidade Papel; Nome/Descricao de->para e as paginas). Sem mudanca = sem registro.
--   aprovar_servico_mo    - o registro de secao `_audit_evento_secao` e SUBSTITUIDO por `_audit_acao` (nunca somado): o MESMO registro de hoje (card, loja, entidade, tabela, dados), agora com o verbo
--                           `aprovou`/`reprovou` e "Aprovou/Reprovou \"<servico>\"" na descricao.
--   reprocessar_faltas_corte - 1 registro-resumo `editou` "Faltas do corte" (nao ha o verbo "reprocessou" nos 32: o mais proximo e editou).
--   integracao_gerar_json_confirmar - 1 registro `editou` "Integracao" (nao ha "gerou" nos 32) com novos/relidos/fotos, so se entregou algum produto.
--   salvar_plan_tecido_cards - o Salvar da tela (o wrapper do core): 1 registro `salvou` "Plan. Tecido" com cards enviados/pulados, avisos e o id da foto de seguranca do estado de ANTES.
--   excluir_loja          - o INSERT direto em audit_log vira `_audit_acao('excluiu', ..., critica)`: o MESMO registro de hoje (acao 'excluir', entidade Loja, tabela tenants, sem loja, descricao "Excluiu Loja ...")
--                           com verbo, origem e autor.
--   _salvar_oc_tecido_core, _salvar_oc_aviamento_core (4 args), salvar_oc_etiqueta (4 args = a OC de Insumo) - 1 registro `editou` por Salvar, SO se algum item da OC mudou de verdade: foto dos itens
--                           ANTES e DEPOIS dentro da propria funcao (nao ha gatilho: as 3 tabelas de itens nao tem tenant_id). Diz quem, qual OC e o que mudou por item (material e cor, de -> para em quantidade,
--                           preco, cancelado...; item acrescentado; item tirado). Chaves "<material - cor> (ponto medio) <campo>": o PRECO sai sob a chave `Preco` (com cedilha; a mascara da 650000 o esconde de quem nao ve custo) e
--                           NUNCA na descricao. Salvar sem mudar = sem registro. As sobrecargas de 3 args (`_salvar_oc_aviamento_core(uuid,jsonb,jsonb)` e `salvar_oc_etiqueta(uuid,jsonb,jsonb)`) sao
--                           mortas (qualquer chamada da "is not unique" junto da de 4 args com DEFAULT) e NAO foram trocadas.
--                           RODADA 2 (so o tecido): o gatilho dos itens da OC de tecido (630000, `audit_ocs_tecido_itens`) fica CALADO (app.audit_silencio = ocs_tecido_itens) do inicio do Salvar ate o bloco do CQ
--                           dos rolos (`_cq_rolos`): os itens PROPRIOS da OC ja saem no registro acima, e o CQ de um rolo (item de OUTRA OC) grava a linha de item do gatilho, com a loja do rolo. A chave volta ao valor de antes.
--                           As 2 auxiliares de item (`_audit_oc_itens_foto`, `_audit_oc_itens_registrar`) NUNCA derrubam o Salvar (revisao I3): erro = linha em audit_falhas; a foto que falha devolve NULO e NULO nao gera registro.
--   excluir_papel         - (revisao I1) as paginas somem em cascata: a foto de ANTES, o gatilho de papel_permissoes calado so no DELETE e 1 registro CRITICO `excluiu` "Permissoes do Papel" com as paginas perdidas.
--   _audit_oc_itens_excluida - NOVA (revisao I4): chamada pelo gatilho BEFORE DELETE do cabecalho da OC (630000); grava 1 registro `excluiu` com a ficha dos itens, sem uma linha por item.
--   _markup_arquitetura_salvar_core, _armario_salvar_core, _armario_duplicar_core, otb_salvar_colecao, set_artigo_categorias, set_empresa_categorias - (rodada 2, "a verificar") SECOES que o servidor apaga e
--                           regrava (faixas e combinacoes do markup; itens do armario; semanas e distribuicao do OTB; categorias do tecido e da empresa): a foto de ANTES, a de DEPOIS e 1 registro `editou`
--                           com o que mudou (linha acrescentada / tirada / campo de -> para), so quando mudou. Sem gatilho de linha nessas tabelas (uma linha por faixa a cada Salvar seria ruido).
--   _audit_secao_foto, _audit_secao_registrar - NOVAS: as 2 auxiliares dessas secoes (foto nula = nao grava; erro vai para audit_falhas; o Salvar nunca cai).
--   NOMES DE CADASTRO (rodada 2, achado de seguranca): as fotos (_audit_oc_itens_foto, _audit_secao_foto, e o nome do item no gatilho dos itens da OC de tecido, 630000) so leem nome de cadastro DA
--                           LOJA do registro-pai (a OC, o escopo do markup, o armario, a colecao, o artigo, a empresa - nunca a loja de quem chama): `tenant_id` do cadastro = o da loja do registro (cadastro global,
--                           de loja nula, continua valendo). Id que existe e nao e da loja (ou nao existe) vira o rotulo fixo "(cadastro nao encontrado)" - a linha nao some. Idem o nome do usuario
--                           (set_user_permissions), do papel (excluir_papel) e do servico (aprovar_servico_mo). As RPCs que gravam o id da tela (otb_salvar_colecao, _markup_arquitetura_salvar_core) NAO foram mexidas.
--   reset_loja, regerar_skus_loja_aplicar - o INSERT direto segue (o texto de `acao` - 'resetar' / 'regerar_skus_loja' - NAO muda, a tela e o leitor contam com ele) e ganha verbo `editou`, origem, motivo
--                           e salvar_id; o autor (user_id e nome) vem de _audit_autor.
--   NAO trocada: otb_confirmar. Com o gatilho de colecoes (630000) o UPDATE de status ja sai com o verbo `confirmou_otb`; trocar a funcao duplicaria o registro (1 linha hoje = 1 linha depois).
--   Auxiliares NOVAS (EXECUTE so service_role; quem as chama sao as RPCs DEFINER acima e os gatilhos da 630000): _audit_perms_snap(text,uuid), _audit_perms_dif(jsonb,jsonb), _audit_oc_itens_foto(text,uuid),
--                           _audit_oc_itens_registrar(text,uuid,jsonb) e _audit_oc_itens_excluida(text,uuid).
--   As RPCs que o navegador chama mantem a ACL de hoje (postgres, authenticated, service_role); os 2 _core de OC seguem so postgres + service_role. NAO se copia o REVOKE da 620000.
-- ACCEPTED-MD5 (md5 do pg_get_functiondef):
--   public.set_user_permissions(uuid,uuid,jsonb)  ANTES 9a0cc89cec2f843ab2a5bf408cafecdf  DEPOIS 7216399024d4fc2a01f726bf2f8a95cb
--   public.salvar_papel(uuid,uuid,text,text,jsonb)  ANTES ede0d4ad42c0f8f772207aae18e4b670  DEPOIS 4bb5049a62c38f58b1ab47b325270049
--   public.aprovar_servico_mo(uuid,uuid,boolean,text)  ANTES 48667b282196830bcb132db561782b84  DEPOIS 719b5aab87af9b6b01ab295f5b6b4f84
--   public.reprocessar_faltas_corte(uuid)  ANTES efb67823cc9961bd7b107debb4cd8b66 (o da 20261028120000, no ar; aceita tambem 37f6c5bd58a024be901140fc70907e3e = o mesmo corpo sem o comentario de abertura)  DEPOIS 47a852b5ba5e19c9d654af85602aed3e
--   public.integracao_gerar_json_confirmar(uuid,jsonb)  ANTES e53973ef946a10dded322143f036508d  DEPOIS f2c7b948efd447c7a9ce8849327f5266
--   public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)  ANTES 0c73eaa77e731f0d92eec26795dace48  DEPOIS 9e71aba7c5cb8a06adc6614799c43144
--   public.excluir_loja(uuid)  ANTES 59233923358161cf99c1733e3d118570  DEPOIS b67e0568e8d5de6572ff0c38ec20796f
--   public.excluir_papel(uuid,uuid)  ANTES 3b6376d53c933686047397b68885b4d8  DEPOIS 2d43168924e7fcebc0541f469c96d00a
--   public._markup_arquitetura_salvar_core(uuid,text,uuid,uuid,uuid,uuid,numeric[],jsonb)  ANTES 560382f580db6bbd21b4a3c395cf147c  DEPOIS 0bdc663da768f1feda8f97e425c8f947
--   public._armario_salvar_core(uuid,uuid,uuid,text,integer,text,jsonb)  ANTES 74a283f00adf263c2e5c1adf676f0766  DEPOIS 8c0dd1c2d498ccfc5f5a3d5d89039ef1
--   public._armario_duplicar_core(uuid,text)  ANTES c671fd93378eeadf819b6a70885d38a6  DEPOIS eb902c14c16bf6e77ab85f4377ddcf94
--   public.otb_salvar_colecao(jsonb)  ANTES 102b85903cb30103c6f68c7715537ba5  DEPOIS a5caeaf4b83076383728492441ff9292
--   public.set_artigo_categorias(uuid,jsonb)  ANTES c36f824b579e000a7a0434169690b562  DEPOIS 5d71a78c2232bfafcb300d8296fea004
--   public.set_empresa_categorias(jsonb,uuid[])  ANTES f03f0ebe89ee8262597bdaa487112457  DEPOIS f01e1a7e9fe9a56198fd66f486ec6af2
--   public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)  ANTES f16794002460b3229e41bbb47c9e765a  DEPOIS 9c0db62ca8417051100e8de3efeb3a93
--   public._salvar_oc_aviamento_core(uuid,jsonb,jsonb,integer)  ANTES b00e6c195035f4588f492e306c4ca536  DEPOIS 464fc1048adf62c7f5724f4e13892dce
--   public.salvar_oc_etiqueta(uuid,jsonb,jsonb,integer)  ANTES ad6c775a57fedcc38fb6711af63237c8  DEPOIS aaa03e0ff0f1f3128ed4ba59115afaf6
--   public.reset_loja(uuid)  ANTES 32cebd6e81bf0ce0d2bd2235c3ac7e3b  DEPOIS 9273eca4b4db53175006da8e6d16e714
--   public.regerar_skus_loja_aplicar(uuid,jsonb)  ANTES 90bed8b60f62326056025ec451a33ceb  DEPOIS f911af1bf50c83d5104be804abfc6ee0
--   public.salvar_mix_padrao(uuid,text,jsonb,integer)  ANTES 91864b9eff8819912f73cb48cdd5a9bd  DEPOIS 9e0aa471e133594bb743b67cb3c92cf3
--   public.salvar_colecao_pv(uuid,jsonb,jsonb)  ANTES 1828b8580ab356f056afa4aebeda0ec7  DEPOIS 9f08a7c014ea52915ea73c1faff1eb3c
--   public._salvar_etiquetas_modelo_core(uuid,jsonb)  ANTES 9d4b01b372c560a4215c0fbb7eeea45a  DEPOIS a20ff847fb9d2b923d372c2c62f536d1
--   public._audit_perms_snap(text,uuid)  ANTES (ausente: funcao NOVA)  DEPOIS d0d6a1776f74b84002fb3cfd10dc0f0b
--   public._audit_perms_dif(jsonb,jsonb)  ANTES (ausente: funcao NOVA)  DEPOIS 0f087083b54bb3879ee4ac0419125c72
--   public._audit_oc_itens_foto(text,uuid)  ANTES (ausente: funcao NOVA)  DEPOIS a2c60382a4ffceba2e27226fe8a14267
--   public._audit_oc_itens_registrar(text,uuid,jsonb)  ANTES (ausente: funcao NOVA)  DEPOIS ce862598467b450bce9a94c7ff877933
--   public._audit_oc_itens_excluida(text,uuid)  ANTES (ausente: funcao NOVA)  DEPOIS a8d8ef077e92344a140dc224ca3559a0
--   public._audit_secao_foto(text,jsonb)  ANTES (ausente: funcao NOVA)  DEPOIS 0deba8ed65728a939900f57505500de4
--   public._audit_secao_registrar(text,jsonb,jsonb)  ANTES (ausente: funcao NOVA)  DEPOIS c9f1039175509464381939f52c08b39d
-- Guarda: a 620000 esta viva (fn_audit md5 2b907aa7457ce5b39c94fa80b5f56ce1 e a _audit_acao no texto da 610000); cada funcao esta no ANTES ou no DEPOIS desta migration (idempotente; texto desconhecido = P0001 `audg640_texto`, NADA muda;
-- uma funcao nova que o 64o trocou = PARE e gere uma 645000). Aplicar com a 630000 viva (a ordem do deploy), mas ela nao e exigida. HORARIO LIVRE: so catalogo (CREATE OR REPLACE), sem lock de tabela.
-- ORDEM: depois da 630000. VOLTA (LIFO): 640000_down (devolve os 19 textos de antes e tira as 7 auxiliares) -> 630000_down_drop (os gatilhos proprios da 630000: sem o silencio deste Salvar o gatilho dos itens
-- gravaria 1 linha por item mexido) -> 630000_down. Com esta migration viva os _down ANTIGOS que fixam o md5 de uma destas 12 funcoes recusam
-- (20261211100000 preco_permissao_atacado_gate_backfill, 20261102100000 integracao_gerar_json, 20261231160000 e1_salvar_unico, 20261231250000 oc_tecido_entrada, 20261101250000 seg_s6_oc_status,
-- 20261103160000 camada_estado_vazio, 20261201120000 regerar_skus_loja): rode o _down desta ANTES deles.
-- PASSO 0 (producao): o md5 de cada funcao da lista ACCEPTED-MD5 tem de ser o ANTES (a guarda recusa texto desconhecido); as sobrecargas de 3 args das OCs nao entram, mas a guarda do $pos$ conta as assinaturas.
-- Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- Volta: supabase/rollback/20261231640000_auditoria_acoes_down.sql.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  IF to_regprocedure('public.fn_audit()') IS NULL OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'audg640_620: fn_audit/_audit_acao ausentes - aplique a 20261231610000 e a 20261231620000 antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.fn_audit()'))) <> '2b907aa7457ce5b39c94fa80b5f56ce1' THEN
    RAISE EXCEPTION 'audg640_620: fn_audit fora do texto da 20261231620000 - aplique a 620000 antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)'))) <> '216e0868db2e6f8e7b4b9888ebea3807' THEN
    RAISE EXCEPTION 'audg640_620: _audit_acao fora do texto da 20261231610000 - aplique a 610000 antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.set_user_permissions(uuid,uuid,jsonb)', '9a0cc89cec2f843ab2a5bf408cafecdf', '7216399024d4fc2a01f726bf2f8a95cb'),
      ('public.salvar_papel(uuid,uuid,text,text,jsonb)', 'ede0d4ad42c0f8f772207aae18e4b670', '4bb5049a62c38f58b1ab47b325270049'),
      ('public.aprovar_servico_mo(uuid,uuid,boolean,text)', '48667b282196830bcb132db561782b84', '719b5aab87af9b6b01ab295f5b6b4f84'),
      ('public.reprocessar_faltas_corte(uuid)', 'efb67823cc9961bd7b107debb4cd8b66', '47a852b5ba5e19c9d654af85602aed3e'),
      ('public.integracao_gerar_json_confirmar(uuid,jsonb)', 'e53973ef946a10dded322143f036508d', 'f2c7b948efd447c7a9ce8849327f5266'),
      ('public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)', '0c73eaa77e731f0d92eec26795dace48', '9e71aba7c5cb8a06adc6614799c43144'),
      ('public.excluir_loja(uuid)', '59233923358161cf99c1733e3d118570', 'b67e0568e8d5de6572ff0c38ec20796f'),
      ('public.excluir_papel(uuid,uuid)', '3b6376d53c933686047397b68885b4d8', '2d43168924e7fcebc0541f469c96d00a'),
      ('public._markup_arquitetura_salvar_core(uuid,text,uuid,uuid,uuid,uuid,numeric[],jsonb)', '560382f580db6bbd21b4a3c395cf147c', '0bdc663da768f1feda8f97e425c8f947'),
      ('public._armario_salvar_core(uuid,uuid,uuid,text,integer,text,jsonb)', '74a283f00adf263c2e5c1adf676f0766', '8c0dd1c2d498ccfc5f5a3d5d89039ef1'),
      ('public._armario_duplicar_core(uuid,text)', 'c671fd93378eeadf819b6a70885d38a6', 'eb902c14c16bf6e77ab85f4377ddcf94'),
      ('public.otb_salvar_colecao(jsonb)', '102b85903cb30103c6f68c7715537ba5', 'a5caeaf4b83076383728492441ff9292'),
      ('public.set_artigo_categorias(uuid,jsonb)', 'c36f824b579e000a7a0434169690b562', '5d71a78c2232bfafcb300d8296fea004'),
      ('public.set_empresa_categorias(jsonb,uuid[])', 'f03f0ebe89ee8262597bdaa487112457', 'f01e1a7e9fe9a56198fd66f486ec6af2'),
      ('public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)', 'f16794002460b3229e41bbb47c9e765a', '9c0db62ca8417051100e8de3efeb3a93'),
      ('public._salvar_oc_aviamento_core(uuid,jsonb,jsonb,integer)', 'b00e6c195035f4588f492e306c4ca536', '464fc1048adf62c7f5724f4e13892dce'),
      ('public.salvar_oc_etiqueta(uuid,jsonb,jsonb,integer)', 'ad6c775a57fedcc38fb6711af63237c8', 'aaa03e0ff0f1f3128ed4ba59115afaf6'),
      ('public.reset_loja(uuid)', '32cebd6e81bf0ce0d2bd2235c3ac7e3b', '9273eca4b4db53175006da8e6d16e714'),
      ('public.regerar_skus_loja_aplicar(uuid,jsonb)', '90bed8b60f62326056025ec451a33ceb', 'f911af1bf50c83d5104be804abfc6ee0'),
      ('public.salvar_mix_padrao(uuid,text,jsonb,integer)', '91864b9eff8819912f73cb48cdd5a9bd', '9e0aa471e133594bb743b67cb3c92cf3'),
      ('public.salvar_colecao_pv(uuid,jsonb,jsonb)', '1828b8580ab356f056afa4aebeda0ec7', '9f08a7c014ea52915ea73c1faff1eb3c'),
      ('public._salvar_etiquetas_modelo_core(uuid,jsonb)', '9d4b01b372c560a4215c0fbb7eeea45a', 'a20ff847fb9d2b923d372c2c62f536d1')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'audg640_texto: % nao existe - nada foi mudado', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    -- a copia local tinha este texto SEM o comentario de abertura (so o comentario muda); a producao tem o da 20261028120000
    IF r.sig = 'public.reprocessar_faltas_corte(uuid)' AND v = '37f6c5bd58a024be901140fc70907e3e' THEN
      CONTINUE;
    END IF;
    IF v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'audg640_texto: % com texto desconhecido (md5 %) - nada foi mudado', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._audit_perms_snap(text,uuid)', 'd0d6a1776f74b84002fb3cfd10dc0f0b'),
      ('public._audit_perms_dif(jsonb,jsonb)', '0f087083b54bb3879ee4ac0419125c72'),
      ('public._audit_oc_itens_foto(text,uuid)', 'a2c60382a4ffceba2e27226fe8a14267'),
      ('public._audit_oc_itens_registrar(text,uuid,jsonb)', 'ce862598467b450bce9a94c7ff877933'),
      ('public._audit_oc_itens_excluida(text,uuid)', 'a8d8ef077e92344a140dc224ca3559a0'),
      ('public._audit_secao_foto(text,jsonb)', '0deba8ed65728a939900f57505500de4'),
      ('public._audit_secao_registrar(text,jsonb,jsonb)', 'c9f1039175509464381939f52c08b39d')
    ) AS x(sig, depois) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure(r.sig))) <> r.depois THEN
      RAISE EXCEPTION 'audg640_texto: % ja existe com texto desconhecido - nada foi mudado', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- as 7 auxiliares NOVAS
CREATE OR REPLACE FUNCTION public._audit_perms_snap(_tipo text, _id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_out jsonb;
BEGIN
  -- Foto das permissoes de UM usuario (as que ele tem de verdade: excecao dele ou o papel) ou de UM papel, no formato {pagina: 'ver' | 'editar' | 'ver e editar'}.
  -- Pagina sem nenhum acesso nao entra. So a auditoria usa: tira a foto antes e depois e a _audit_perms_dif compara.
  IF _tipo = 'usuario' THEN
    SELECT coalesce(jsonb_object_agg(e.pagina, CASE WHEN e.pode_ver AND e.pode_editar THEN 'ver e editar' WHEN e.pode_editar THEN 'editar' ELSE 'ver' END), '{}'::jsonb)
      INTO v_out FROM public._perm_efetiva(_id) e;
  ELSIF _tipo = 'papel' THEN
    SELECT coalesce(jsonb_object_agg(pp.pagina, CASE WHEN pp.pode_ver AND pp.pode_editar THEN 'ver e editar' WHEN pp.pode_editar THEN 'editar' ELSE 'ver' END), '{}'::jsonb)
      INTO v_out FROM public.papel_permissoes pp WHERE pp.papel_id = _id AND (pp.pode_ver OR pp.pode_editar);
  ELSE
    v_out := '{}'::jsonb;
  END IF;
  RETURN v_out;
END
$function$;

CREATE OR REPLACE FUNCTION public._audit_perms_dif(_antes jsonb, _depois jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_out jsonb;
BEGIN
  -- Compara 2 fotos de permissoes (_audit_perms_snap): so as paginas que mudaram, {pagina: {de, para}}; pagina fora da foto = 'sem acesso'. Pura: so olha os argumentos.
  SELECT coalesce(jsonb_object_agg(k.pagina, jsonb_build_object('de', coalesce(_antes ->> k.pagina, 'sem acesso'), 'para', coalesce(_depois ->> k.pagina, 'sem acesso'))), '{}'::jsonb)
    INTO v_out
    FROM (SELECT jsonb_object_keys(CASE WHEN jsonb_typeof(_antes) = 'object' THEN _antes ELSE '{}'::jsonb END) AS pagina
          UNION
          SELECT jsonb_object_keys(CASE WHEN jsonb_typeof(_depois) = 'object' THEN _depois ELSE '{}'::jsonb END)) k
   WHERE coalesce(_antes ->> k.pagina, 'sem acesso') IS DISTINCT FROM coalesce(_depois ->> k.pagina, 'sem acesso');
  RETURN v_out;
END
$function$;

CREATE OR REPLACE FUNCTION public._audit_oc_itens_foto(_tipo text, _oc_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_out jsonb := '{}'::jsonb;
  v_tenant uuid;
  v_msg text;
  v_sqlstate text;
BEGIN
  -- Foto dos itens de UMA OC (tipo tecido, aviamento ou insumo) no formato {id_do_item: {nome, mat, var, qp, qr, preco, canc, ...}}. So a auditoria usa: tira a foto ANTES e DEPOIS do Salvar
  -- e a _audit_oc_itens_registrar compara. Texto vazio vale nulo; numero e boolean ficam como estao no banco (0 e nulo sao coisas diferentes). OC sem id (Salvar de OC nova) = foto vazia.
  IF _oc_id IS NULL THEN
    RETURN v_out;
  END IF;
  -- Os nomes (material, cor, apelido) vem SO de cadastro DA LOJA da OC (a loja do registro-pai, nunca a de quem chama): um id de outra loja (o payload da tela e livre) nao pode botar o nome dela
  -- na Auditoria. Id que existe e nao e da loja (ou nao existe) sai com o rotulo fixo "(cadastro nao encontrado)" - nunca some em silencio. Cadastro global (loja nula) continua valendo.
  IF _tipo = 'tecido' THEN
    SELECT o.tenant_id INTO v_tenant FROM public.ocs_tecido o WHERE o.id = _oc_id;
    SELECT coalesce(jsonb_object_agg(i.id::text, jsonb_build_object(
             'nome', btrim(coalesce(CASE WHEN i.artigo_id IS NOT NULL AND a.id IS NULL THEN '(cadastro não encontrado)' ELSE a.nome END, '') || CASE WHEN x.cor <> '' THEN ' - ' || x.cor ELSE '' END),
             'mat', i.artigo_id, 'var', i.variante_tecido_id,
             'qp', i.quantidade_pedida, 'qr', i.quantidade_recebida, 'preco', i.preco, 'canc', coalesce(i.cancelado, false),
             'rend', i.rendimento, 'rolos', i.rolos_planejados,
             'cqok', coalesce(i.cq_ok, false), 'cqal', i.cq_alerta_status::text, 'cqobs', nullif(btrim(i.cq_observacao), ''))), '{}'::jsonb)
      INTO v_out
      FROM public.ocs_tecido_itens i
      LEFT JOIN public.artigos a ON a.id = i.artigo_id AND coalesce(a.tenant_id, v_tenant) = v_tenant
      LEFT JOIN public.variantes_tecido vt ON vt.id = i.variante_tecido_id AND coalesce(vt.tenant_id, v_tenant) = v_tenant
      LEFT JOIN public.cores c ON c.id = vt.cor_id AND coalesce(c.tenant_id, v_tenant) = v_tenant
      LEFT JOIN public.cores_apelido ca ON ca.id = vt.cor_apelido_id AND coalesce(ca.tenant_id, v_tenant) = v_tenant
      CROSS JOIN LATERAL (SELECT btrim(CASE WHEN i.variante_tecido_id IS NOT NULL AND vt.id IS NULL THEN '(cadastro não encontrado)' WHEN vt.cor_id IS NOT NULL AND c.id IS NULL THEN '(cadastro não encontrado)' ELSE coalesce(c.nome, vt.nome_variante, '') END || CASE WHEN vt.cor_apelido_id IS NOT NULL AND ca.id IS NULL THEN ' ' || '(cadastro não encontrado)' ELSE coalesce(' (' || ca.nome || ')', '') END) AS cor) x
     WHERE i.oc_tecido_id = _oc_id;
  ELSIF _tipo = 'aviamento' THEN
    SELECT o.tenant_id INTO v_tenant FROM public.ocs_aviamento o WHERE o.id = _oc_id;
    SELECT coalesce(jsonb_object_agg(i.id::text, jsonb_build_object(
             'nome', btrim(coalesce(CASE WHEN i.aviamento_id IS NOT NULL AND av.id IS NULL THEN '(cadastro não encontrado)' ELSE av.codigo_nome END, '') || CASE WHEN x.cor <> '' THEN ' - ' || x.cor ELSE '' END),
             'mat', i.aviamento_id, 'var', i.variante_aviamento_id,
             'qp', i.quantidade_pedida, 'qr', i.quantidade_recebida, 'preco', i.preco, 'canc', coalesce(i.cancelado, false))), '{}'::jsonb)
      INTO v_out
      FROM public.ocs_aviamento_itens i
      LEFT JOIN public.aviamentos av ON av.id = i.aviamento_id AND coalesce(av.tenant_id, v_tenant) = v_tenant
      LEFT JOIN public.variantes_aviamento va ON va.id = i.variante_aviamento_id AND coalesce(va.tenant_id, v_tenant) = v_tenant
      LEFT JOIN public.cores c ON c.id = va.cor_id AND coalesce(c.tenant_id, v_tenant) = v_tenant
      LEFT JOIN public.cores_apelido ca ON ca.id = va.cor_apelido_id AND coalesce(ca.tenant_id, v_tenant) = v_tenant
      CROSS JOIN LATERAL (SELECT btrim(CASE WHEN i.variante_aviamento_id IS NOT NULL AND va.id IS NULL THEN '(cadastro não encontrado)' WHEN va.cor_id IS NOT NULL AND c.id IS NULL THEN '(cadastro não encontrado)' ELSE coalesce(c.nome, va.nome_variante, '') END || CASE WHEN va.cor_apelido_id IS NOT NULL AND ca.id IS NULL THEN ' ' || '(cadastro não encontrado)' ELSE coalesce(' (' || ca.nome || ')', '') END) AS cor) x
     WHERE i.oc_aviamento_id = _oc_id;
  ELSIF _tipo = 'insumo' THEN
    SELECT o.tenant_id INTO v_tenant FROM public.ocs_etiqueta o WHERE o.id = _oc_id;
    SELECT coalesce(jsonb_object_agg(i.id::text, jsonb_build_object(
             'nome', btrim(coalesce(CASE WHEN i.etiqueta_id IS NOT NULL AND e.id IS NULL THEN '(cadastro não encontrado)' ELSE e.nome END, '') || CASE WHEN x.cor <> '' THEN ' - ' || x.cor ELSE '' END),
             'mat', i.etiqueta_id, 'var', i.variante_etiqueta_id,
             'qp', i.quantidade_pedida, 'qr', i.quantidade_recebida, 'preco', i.preco, 'canc', coalesce(i.cancelado, false))), '{}'::jsonb)
      INTO v_out
      FROM public.ocs_etiqueta_itens i
      LEFT JOIN public.etiquetas e ON e.id = i.etiqueta_id AND coalesce(e.tenant_id, v_tenant) = v_tenant
      LEFT JOIN public.variantes_etiqueta ve ON ve.id = i.variante_etiqueta_id AND coalesce(ve.tenant_id, v_tenant) = v_tenant
      LEFT JOIN public.cores c ON c.id = ve.cor_id AND coalesce(c.tenant_id, v_tenant) = v_tenant
      CROSS JOIN LATERAL (SELECT btrim(CASE WHEN i.variante_etiqueta_id IS NOT NULL AND ve.id IS NULL THEN '(cadastro não encontrado)' ELSE coalesce(ve.tamanho, '') || ' ' || coalesce(CASE WHEN ve.cor_id IS NOT NULL AND c.id IS NULL THEN '(cadastro não encontrado)' ELSE c.nome END, '') END) AS cor) x
     WHERE i.oc_etiqueta_id = _oc_id;
  END IF;
  RETURN v_out;
EXCEPTION WHEN OTHERS THEN
  -- A foto que falha devolve NULO (NAO o vazio: vazio faria todos os itens sairem como "acrescentados"); o _audit_oc_itens_registrar sai sem gravar quando a foto de antes e nula. O Salvar da OC nunca cai
  -- por causa do registro (a auditoria nao e critica aqui): a falha fica em audit_falhas.
  GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  BEGIN
    INSERT INTO public.audit_falhas (tabela, operacao, sqlstate, mensagem, user_id)
    VALUES ('oc_itens_' || coalesce(_tipo, '?'), 'FOTO', v_sqlstate, left(v_msg, 500), auth.uid());
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NULL;
END
$function$;

CREATE OR REPLACE FUNCTION public._audit_oc_itens_registrar(_tipo text, _oc_id uuid, _antes jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ent text;
  v_tab text;
  v_antes jsonb := coalesce(_antes, '{}'::jsonb);
  v_depois jsonb;
  v_dados jsonb := '{}'::jsonb;
  v_tenant uuid;
  v_num text;
  v_novos int := 0;
  v_alt int := 0;
  v_tirados int := 0;
  v_partes text[] := ARRAY[]::text[];
  v_mudou boolean;
  v_a jsonb;
  v_d jsonb;
  k record;
  f record;
  v_msg text;
  v_sqlstate text;
BEGIN
  -- Compara a foto de ANTES (a que o Salvar tirou) com a de DEPOIS e grava UM registro `editou` por Salvar, so se algum item mudou de verdade: item acrescentado, tirado ou mudado,
  -- com de -> para por campo. A chave de cada campo e "<material - cor> · <campo>": o texto depois do ultimo "·" e o que a mascara da leitura (650000) reconhece - Preco (de verdade) fica
  -- mascarado para quem nao ve custo e quantidade, cancelado, status e variante seguem a vista. A descricao NUNCA leva preco/custo. Falha ao registrar = a linha vai para audit_falhas
  -- e o Salvar da OC segue (como o gatilho das outras tabelas): a auditoria nao e critica aqui.
  IF _oc_id IS NULL OR _antes IS NULL THEN
    RETURN;   -- foto de antes nula = a foto falhou (ver _audit_oc_itens_foto): nao grava nada (vazio valeria "todos acrescentados")
  END IF;
  IF _tipo = 'tecido' THEN
    v_ent := 'Itens da OC de Tecido'; v_tab := 'ocs_tecido';
  ELSIF _tipo = 'aviamento' THEN
    v_ent := 'Itens da OC de Aviamento'; v_tab := 'ocs_aviamento';
  ELSIF _tipo = 'insumo' THEN
    v_ent := 'Itens da OC de Insumo'; v_tab := 'ocs_etiqueta';
  ELSE
    RETURN;
  END IF;
  v_depois := public._audit_oc_itens_foto(_tipo, _oc_id);
  IF v_depois IS NULL OR v_antes = v_depois THEN
    RETURN;
  END IF;
  FOR k IN
    SELECT t.id,
           CASE WHEN count(*) OVER (PARTITION BY t.rot) > 1 THEN t.rot || ' #' || row_number() OVER (PARTITION BY t.rot ORDER BY t.id) ELSE t.rot END AS rot,
           v_antes -> t.id AS a, v_depois -> t.id AS d
      FROM (SELECT u.id,
                   replace(replace(replace(coalesce(nullif(coalesce(v_depois -> u.id, v_antes -> u.id) ->> 'nome', ''), 'Item'), chr(183), '-'), chr(8212), '-'), '|', '/') AS rot
              FROM (SELECT jsonb_object_keys(v_antes) AS id UNION SELECT jsonb_object_keys(v_depois)) u) t
     ORDER BY 2, 1
  LOOP
    v_a := k.a;
    v_d := k.d;
    IF v_a IS NULL THEN
      v_novos := v_novos + 1;
      v_dados := v_dados || jsonb_build_object(k.rot || ' · Status', jsonb_build_object('de', 'null'::jsonb, 'para', 'acrescentado'));
    ELSIF v_d IS NULL THEN
      v_tirados := v_tirados + 1;
      v_dados := v_dados || jsonb_build_object(k.rot || ' · Status', jsonb_build_object('de', 'na OC', 'para', 'tirado'));
    END IF;
    IF v_a IS NULL OR v_d IS NULL THEN
      -- item que entrou ou saiu: o que ele tinha de nao vazio (a quantidade pedida sempre)
      FOR f IN SELECT * FROM (VALUES ('qp', 'Quantidade pedida'), ('qr', 'Quantidade recebida'), ('preco', 'Preço'), ('canc', 'Cancelado'), ('rend', 'Rendimento'),
                                    ('rolos', 'Rolos planejados'), ('cqok', 'CQ aprovado'), ('cqal', 'CQ alerta'), ('cqobs', 'CQ observação')) AS x(chave, rotulo) LOOP
        IF f.chave = 'qp' OR coalesce(coalesce(v_a, v_d) -> f.chave, 'null'::jsonb) NOT IN ('null'::jsonb, 'false'::jsonb, '0'::jsonb, '[]'::jsonb, '""'::jsonb, '"sem_alerta"'::jsonb) THEN
          v_dados := v_dados || jsonb_build_object(k.rot || ' · ' || f.rotulo,
            jsonb_build_object('de', coalesce(v_a -> f.chave, 'null'::jsonb), 'para', coalesce(v_d -> f.chave, 'null'::jsonb)));
        END IF;
      END LOOP;
    ELSE
      v_mudou := false;
      IF (v_a ->> 'mat') IS DISTINCT FROM (v_d ->> 'mat') OR (v_a ->> 'var') IS DISTINCT FROM (v_d ->> 'var') THEN
        v_mudou := true;
        v_dados := v_dados || jsonb_build_object(k.rot || ' · Variante', jsonb_build_object('de', v_a ->> 'nome', 'para', v_d ->> 'nome'));
      END IF;
      FOR f IN SELECT * FROM (VALUES ('qp', 'Quantidade pedida'), ('qr', 'Quantidade recebida'), ('preco', 'Preço'), ('canc', 'Cancelado'), ('rend', 'Rendimento'),
                                    ('rolos', 'Rolos planejados'), ('cqok', 'CQ aprovado'), ('cqal', 'CQ alerta'), ('cqobs', 'CQ observação')) AS x(chave, rotulo) LOOP
        IF (v_a -> f.chave) IS DISTINCT FROM (v_d -> f.chave) THEN
          v_mudou := true;
          v_dados := v_dados || jsonb_build_object(k.rot || ' · ' || f.rotulo,
            jsonb_build_object('de', coalesce(v_a -> f.chave, 'null'::jsonb), 'para', coalesce(v_d -> f.chave, 'null'::jsonb)));
        END IF;
      END LOOP;
      IF v_mudou THEN
        v_alt := v_alt + 1;
      END IF;
    END IF;
  END LOOP;
  IF v_dados = '{}'::jsonb THEN
    RETURN;
  END IF;
  IF _tipo = 'tecido' THEN
    SELECT o.tenant_id, o.numero_pedido INTO v_tenant, v_num FROM public.ocs_tecido o WHERE o.id = _oc_id;
  ELSIF _tipo = 'aviamento' THEN
    SELECT o.tenant_id, o.numero_pedido INTO v_tenant, v_num FROM public.ocs_aviamento o WHERE o.id = _oc_id;
  ELSE
    SELECT o.tenant_id, o.numero_pedido INTO v_tenant, v_num FROM public.ocs_etiqueta o WHERE o.id = _oc_id;
  END IF;
  IF v_novos > 0 THEN
    v_partes := v_partes || (v_novos::text || ' acrescentado' || CASE WHEN v_novos > 1 THEN 's' ELSE '' END);
  END IF;
  IF v_alt > 0 THEN
    v_partes := v_partes || (v_alt::text || ' alterado' || CASE WHEN v_alt > 1 THEN 's' ELSE '' END);
  END IF;
  IF v_tirados > 0 THEN
    v_partes := v_partes || (v_tirados::text || ' tirado' || CASE WHEN v_tirados > 1 THEN 's' ELSE '' END);
  END IF;
  PERFORM public._audit_acao('editou', v_ent, v_tab, _oc_id, v_tenant, 'Alterou os itens da OC ' || coalesce(v_num, '') || ': ' || array_to_string(v_partes, ', '), v_dados, false);
EXCEPTION WHEN OTHERS THEN
  -- a comparacao ou o registro falhou: o Salvar da OC segue e a falha fica em audit_falhas
  GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  BEGIN
    INSERT INTO public.audit_falhas (tabela, operacao, sqlstate, mensagem, user_id, tenant_id)
    VALUES (coalesce(v_tab, 'oc_itens'), 'ITENS', v_sqlstate, left(v_msg, 500), auth.uid(), v_tenant);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN;
END
$function$;

CREATE OR REPLACE FUNCTION public._audit_oc_itens_excluida(_tipo text, _oc_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ent text;
  v_tab text;
  v_foto jsonb;
  v_dados jsonb := '{}'::jsonb;
  v_tenant uuid;
  v_num text;
  v_n int := 0;
  k record;
  f record;
  v_msg text;
  v_sqlstate text;
BEGIN
  -- Chamada pelo gatilho BEFORE DELETE do cabecalho da OC (630000): os itens somem em cascata junto com a OC, e o registro do cabecalho (fn_audit) so tem o cabecalho. Aqui sai UM registro `excluiu`
  -- com a ficha dos itens (material - cor, quantidade, preco... de -> vazio), SEM uma linha por item. Tem de ser ANTES do DELETE: depois da cascata os itens ja nao existem. Nao critico: se falhar, a
  -- exclusao da OC segue e a falha vai para audit_falhas.
  IF _oc_id IS NULL THEN
    RETURN;
  END IF;
  IF _tipo = 'tecido' THEN
    v_ent := 'Itens da OC de Tecido'; v_tab := 'ocs_tecido';
    SELECT o.tenant_id, o.numero_pedido INTO v_tenant, v_num FROM public.ocs_tecido o WHERE o.id = _oc_id;
  ELSIF _tipo = 'aviamento' THEN
    v_ent := 'Itens da OC de Aviamento'; v_tab := 'ocs_aviamento';
    SELECT o.tenant_id, o.numero_pedido INTO v_tenant, v_num FROM public.ocs_aviamento o WHERE o.id = _oc_id;
  ELSIF _tipo = 'insumo' THEN
    v_ent := 'Itens da OC de Insumo'; v_tab := 'ocs_etiqueta';
    SELECT o.tenant_id, o.numero_pedido INTO v_tenant, v_num FROM public.ocs_etiqueta o WHERE o.id = _oc_id;
  ELSE
    RETURN;
  END IF;
  v_foto := public._audit_oc_itens_foto(_tipo, _oc_id);
  IF v_foto IS NULL OR v_foto = '{}'::jsonb THEN
    RETURN;
  END IF;
  FOR k IN
    SELECT t.id,
           CASE WHEN count(*) OVER (PARTITION BY t.rot) > 1 THEN t.rot || ' #' || row_number() OVER (PARTITION BY t.rot ORDER BY t.id) ELSE t.rot END AS rot,
           v_foto -> t.id AS a
      FROM (SELECT u AS id, replace(replace(replace(coalesce(nullif((v_foto -> u) ->> 'nome', ''), 'Item'), chr(183), '-'), chr(8212), '-'), '|', '/') AS rot
              FROM jsonb_object_keys(v_foto) AS u) t
     ORDER BY 2, 1
  LOOP
    v_n := v_n + 1;
    v_dados := v_dados || jsonb_build_object(k.rot || ' · Status', jsonb_build_object('de', 'na OC', 'para', 'OC excluída'));
    FOR f IN SELECT * FROM (VALUES ('qp', 'Quantidade pedida'), ('qr', 'Quantidade recebida'), ('preco', 'Preço'), ('canc', 'Cancelado'), ('rend', 'Rendimento'),
                                  ('rolos', 'Rolos planejados'), ('cqok', 'CQ aprovado'), ('cqal', 'CQ alerta'), ('cqobs', 'CQ observação')) AS x(chave, rotulo) LOOP
      IF f.chave = 'qp' OR coalesce(k.a -> f.chave, 'null'::jsonb) NOT IN ('null'::jsonb, 'false'::jsonb, '0'::jsonb, '[]'::jsonb, '""'::jsonb, '"sem_alerta"'::jsonb) THEN
        v_dados := v_dados || jsonb_build_object(k.rot || ' · ' || f.rotulo, jsonb_build_object('de', coalesce(k.a -> f.chave, 'null'::jsonb), 'para', 'null'::jsonb));
      END IF;
    END LOOP;
  END LOOP;
  PERFORM public._audit_acao('excluiu', v_ent, v_tab, _oc_id, v_tenant, 'Excluiu a OC ' || coalesce(v_num, '') || ' com ' || v_n || CASE WHEN v_n > 1 THEN ' itens' ELSE ' item' END, v_dados, false);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  BEGIN
    INSERT INTO public.audit_falhas (tabela, operacao, sqlstate, mensagem, user_id, tenant_id)
    VALUES (coalesce(v_tab, 'oc_itens'), 'EXCLUIDA', v_sqlstate, left(v_msg, 500), auth.uid(), v_tenant);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN;
END
$function$;

CREATE OR REPLACE FUNCTION public._audit_secao_foto(_tipo text, _chave jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_out jsonb := '{}'::jsonb;
  v_nil constant uuid := '00000000-0000-0000-0000-000000000000';
  v_id uuid := nullif(_chave ->> 'id', '')::uuid;
  v_tenant uuid;
  v_msg text;
  v_sqlstate text;
BEGIN
  -- Os nomes (linha, grupo, categoria, cor, modelo, subcolecao...) vem SO de cadastro DA LOJA do registro-pai (o escopo do markup, o armario, a colecao, o padrao do mix, o artigo ou a empresa - nunca a loja de quem chama):
  -- o id que a tela manda e livre, e um id de outra loja nao pode botar o nome dela na Auditoria. Id que existe e nao e da loja (ou nao existe) sai com o rotulo fixo "(cadastro nao encontrado)" - nao some em
  -- silencio. Cadastro global (loja nula) continua valendo.
  v_tenant := CASE _tipo
                WHEN 'markup' THEN nullif(_chave ->> 'tenant', '')::uuid
                WHEN 'armario' THEN (SELECT a.tenant_id FROM public.armarios a WHERE a.id = v_id)
                WHEN 'otb_semanas' THEN (SELECT c.tenant_id FROM public.colecoes c WHERE c.id = v_id)
                WHEN 'artigo_cat' THEN (SELECT a.tenant_id FROM public.artigos a WHERE a.id = v_id)
                WHEN 'empresa_cat' THEN (SELECT e.tenant_id FROM public.empresas e WHERE e.id = v_id)
                WHEN 'mix_padrao' THEN (SELECT mp.tenant_id FROM public.mix_padroes mp WHERE mp.id = v_id)
                WHEN 'colecao_pv' THEN (SELECT c.tenant_id FROM public.colecoes c WHERE c.id = v_id)
              END;
  -- Foto de uma SECAO que o servidor apaga e regrava (markup, itens do armario, semanas do OTB, padrao do mix, poder de venda, categorias do tecido e da empresa), no formato {linha: {campo: valor}}: a chave e o rotulo legivel da linha
  -- (nomes, nunca ids). So a auditoria usa: o Salvar tira a foto ANTES, regrava, e a _audit_secao_registrar compara. Fechada para quem faz login (como as outras auxiliares: quem chama e a RPC DEFINER).
  -- Foto que falha = NULO (nunca vazio, que valeria "tudo acrescentado") e a falha vai para audit_falhas: o Salvar nunca cai por causa do registro.
  IF _tipo = 'markup' THEN
    SELECT coalesce(jsonb_object_agg(q.k, q.v), '{}'::jsonb) INTO v_out FROM (
      -- o nome do campo NAO leva o numero da faixa (a mascara da leitura troca so valores, nunca nome de campo): "Faixa 1", "Faixa 2"... pela ordem do valor; o valor vai dentro, na chave Valor
      SELECT 'Faixa ' || (row_number() OVER (ORDER BY f.valor))::text AS k, jsonb_build_object('Valor', f.valor::float8) AS v
        FROM public.markup_faixas f
       WHERE f.tenant_id = (_chave ->> 'tenant')::uuid AND f.nivel = _chave ->> 'nivel'
         AND coalesce(f.colecao_id, v_nil) = coalesce(nullif(_chave ->> 'colecao_id', '')::uuid, v_nil)
         AND coalesce(f.subcolecao_id, v_nil) = coalesce(nullif(_chave ->> 'subcolecao_id', '')::uuid, v_nil)
         AND coalesce(f.mes_id, v_nil) = coalesce(nullif(_chave ->> 'mes_id', '')::uuid, v_nil)
         AND coalesce(f.ano_id, v_nil) = coalesce(nullif(_chave ->> 'ano_id', '')::uuid, v_nil)
      UNION ALL
      -- R2-M1: ordenacao deterministica pelos ids das dimensoes (nunca m.id, que nasce novo a cada Salvar)
      SELECT x.rot || CASE WHEN count(*) OVER (PARTITION BY x.rot) > 1 THEN ' #' || row_number() OVER (PARTITION BY x.rot ORDER BY x.ord) ELSE '' END, x.v
        FROM (
          SELECT coalesce(m.linha_id::text, '') || '|' || coalesce(m.grupo_id::text, '') || '|' || coalesce(m.categoria_id::text, '') || '|' || coalesce(m.subcategoria1_id::text, '') || '|' || coalesce(m.categoria_tecido_id::text, '') || '|' || coalesce(m.subcategoria_tecido_id::text, '') AS ord,
                 replace(replace(coalesce(nullif(concat_ws(' / ', CASE WHEN m.linha_id IS NOT NULL AND l.id IS NULL THEN '(cadastro não encontrado)' ELSE l.nome END, CASE WHEN m.grupo_id IS NOT NULL AND g.id IS NULL THEN '(cadastro não encontrado)' ELSE g.nome END, CASE WHEN m.categoria_id IS NOT NULL AND ca.id IS NULL THEN '(cadastro não encontrado)' ELSE ca.nome END, CASE WHEN m.subcategoria1_id IS NOT NULL AND s1.id IS NULL THEN '(cadastro não encontrado)' ELSE s1.nome END, CASE WHEN m.categoria_tecido_id IS NOT NULL AND ct.id IS NULL THEN '(cadastro não encontrado)' ELSE ct.nome END, CASE WHEN m.subcategoria_tecido_id IS NOT NULL AND st.id IS NULL THEN '(cadastro não encontrado)' ELSE st.nome END), ''), 'Todas'), chr(183), '-'), '|', '/') AS rot,
                 jsonb_build_object('Markup', m.markup::float8, 'Preço mínimo', m.preco_min::float8, 'Preço máximo', m.preco_max::float8, 'Modelos alvo', m.modelos_alvo, 'Ocasião', m.ocasiao) AS v
            FROM public.markup_arquitetura m
            LEFT JOIN public.linhas l ON l.id = m.linha_id AND coalesce(l.tenant_id, v_tenant) = v_tenant
            LEFT JOIN public.grupos_produto g ON g.id = m.grupo_id AND coalesce(g.tenant_id, v_tenant) = v_tenant
            LEFT JOIN public.categorias_produto ca ON ca.id = m.categoria_id AND coalesce(ca.tenant_id, v_tenant) = v_tenant
            LEFT JOIN public.subcategorias1_produto s1 ON s1.id = m.subcategoria1_id AND coalesce(s1.tenant_id, v_tenant) = v_tenant
            LEFT JOIN public.categorias_tecido ct ON ct.id = m.categoria_tecido_id AND coalesce(ct.tenant_id, v_tenant) = v_tenant
            LEFT JOIN public.subcategorias_tecido st ON st.id = m.subcategoria_tecido_id AND coalesce(st.tenant_id, v_tenant) = v_tenant
           WHERE m.tenant_id = (_chave ->> 'tenant')::uuid AND m.nivel = _chave ->> 'nivel'
             AND coalesce(m.colecao_id, v_nil) = coalesce(nullif(_chave ->> 'colecao_id', '')::uuid, v_nil)
             AND coalesce(m.subcolecao_id, v_nil) = coalesce(nullif(_chave ->> 'subcolecao_id', '')::uuid, v_nil)
             AND coalesce(m.mes_id, v_nil) = coalesce(nullif(_chave ->> 'mes_id', '')::uuid, v_nil)
             AND coalesce(m.ano_id, v_nil) = coalesce(nullif(_chave ->> 'ano_id', '')::uuid, v_nil)
        ) x
    ) q;
  ELSIF _tipo = 'armario' THEN
    SELECT coalesce(jsonb_object_agg(q.k, q.v), '{}'::jsonb) INTO v_out FROM (
      -- R2-M1: ordenacao deterministica por modelo|cor|apelido|ordem (nunca ai.id, que muda a cada Salvar)
      SELECT x.rot || CASE WHEN count(*) OVER (PARTITION BY x.rot) > 1 THEN ' #' || row_number() OVER (PARTITION BY x.rot ORDER BY x.ord) ELSE '' END AS k, x.v
        FROM (
          SELECT coalesce(ai.modelo_id::text, '') || '|' || coalesce(ai.cor_id::text, '') || '|' || coalesce(ai.cor_apelido_id::text, '') || '|' || lpad(coalesce(ai.ordem, 0)::text, 9, '0') AS ord,
                 replace(replace(btrim(coalesce(CASE WHEN ai.modelo_id IS NOT NULL AND mo.id IS NULL THEN '(cadastro não encontrado)' ELSE mo.nome END, '') || CASE WHEN cc.cor <> '' THEN ' - ' || cc.cor ELSE '' END), chr(183), '-'), '|', '/') AS rot,
                 jsonb_build_object('Posição', ai.ordem) AS v
            FROM public.armario_itens ai
            LEFT JOIN public.modelos mo ON mo.id = ai.modelo_id AND coalesce(mo.tenant_id, v_tenant) = v_tenant
            LEFT JOIN public.cores c ON c.id = ai.cor_id AND coalesce(c.tenant_id, v_tenant) = v_tenant
            LEFT JOIN public.cores_apelido ca ON ca.id = ai.cor_apelido_id AND coalesce(ca.tenant_id, v_tenant) = v_tenant
            CROSS JOIN LATERAL (SELECT btrim(coalesce(CASE WHEN ai.cor_id IS NOT NULL AND c.id IS NULL THEN '(cadastro não encontrado)' ELSE c.nome END, '') || CASE WHEN ai.cor_apelido_id IS NOT NULL AND ca.id IS NULL THEN ' (cadastro não encontrado)' ELSE coalesce(' (' || ca.nome || ')', '') END) AS cor) cc
           WHERE ai.armario_id = v_id
        ) x
    ) q;
  ELSIF _tipo = 'otb_semanas' THEN
    -- (2 ids de fora da loja viram o MESMO rotulo: o "#n" separa as linhas, para uma nao engolir a outra; a ordem do "#n" vem do id do cadastro, que nao muda a cada Salvar)
    SELECT coalesce(jsonb_object_agg(q.k, q.v), '{}'::jsonb) INTO v_out FROM (
      SELECT x.rot || CASE WHEN count(*) OVER (PARTITION BY x.rot) > 1 THEN ' #' || row_number() OVER (PARTITION BY x.rot ORDER BY x.ord) ELSE '' END AS k, x.v
        FROM (
          SELECT 'Semana ' || s.semana || ' (' || coalesce(replace(replace(CASE WHEN s.subcolecao_id IS NOT NULL AND cs.id IS NULL THEN '(cadastro não encontrado)' ELSE cs.nome END, chr(183), '-'), '|', '/'), 'coleção') || ')' AS rot,
                 jsonb_build_object('Planejado', s.qtd_planejada, 'Texto', s.texto, 'Data', s.data::text) AS v, coalesce(s.subcolecao_id::text, '') AS ord
            FROM public.colecao_semanas s
            LEFT JOIN public.colecao_subcolecoes cs ON cs.id = s.subcolecao_id AND coalesce(cs.tenant_id, v_tenant) = v_tenant
           WHERE s.colecao_id = v_id
          UNION ALL
          SELECT 'Semana ' || d.semana || ' (' || coalesce(replace(replace(CASE WHEN d.subcolecao_id IS NOT NULL AND cs.id IS NULL THEN '(cadastro não encontrado)' ELSE cs.nome END, chr(183), '-'), '|', '/'), 'coleção') || ') - ' || coalesce(replace(replace(CASE WHEN d.categoria_id IS NOT NULL AND cat.id IS NULL THEN '(cadastro não encontrado)' ELSE cat.nome END, chr(183), '-'), '|', '/'), '?'),
                 jsonb_build_object('Quantidade', d.qtd), coalesce(d.subcolecao_id::text, '') || coalesce(d.categoria_id::text, '')
            FROM public.colecao_semana_categorias d
            LEFT JOIN public.colecao_subcolecoes cs ON cs.id = d.subcolecao_id AND coalesce(cs.tenant_id, v_tenant) = v_tenant
            LEFT JOIN public.categorias_produto cat ON cat.id = d.categoria_id AND coalesce(cat.tenant_id, v_tenant) = v_tenant
           WHERE d.colecao_id = v_id
        ) x
    ) q;
  ELSIF _tipo = 'artigo_cat' THEN
    SELECT coalesce(jsonb_object_agg(q.k, q.v), '{}'::jsonb) INTO v_out FROM (
      SELECT x.rot || CASE WHEN count(*) OVER (PARTITION BY x.rot) > 1 THEN ' #' || row_number() OVER (PARTITION BY x.rot ORDER BY x.ord) ELSE '' END AS k, x.v
        FROM (
          SELECT replace(replace(CASE WHEN a.categoria_tecido_id IS NOT NULL AND ct.id IS NULL THEN '(cadastro não encontrado)' ELSE ct.nome END, chr(183), '-'), '|', '/') AS rot, jsonb_build_object('Subcategoria', CASE WHEN a.subcategoria_tecido_id IS NOT NULL AND st.id IS NULL THEN '(cadastro não encontrado)' ELSE st.nome END) AS v,
                 a.categoria_tecido_id::text || coalesce(a.subcategoria_tecido_id::text, '') AS ord
            FROM public.artigo_categorias_tecido a
            LEFT JOIN public.categorias_tecido ct ON ct.id = a.categoria_tecido_id AND coalesce(ct.tenant_id, v_tenant) = v_tenant
            LEFT JOIN public.subcategorias_tecido st ON st.id = a.subcategoria_tecido_id AND coalesce(st.tenant_id, v_tenant) = v_tenant
           WHERE a.artigo_id = v_id
        ) x
    ) q;
  ELSIF _tipo = 'empresa_cat' THEN
    SELECT coalesce(jsonb_object_agg(q.k, q.v), '{}'::jsonb) INTO v_out FROM (
      SELECT x.rot || CASE WHEN count(*) OVER (PARTITION BY x.rot) > 1 THEN ' #' || row_number() OVER (PARTITION BY x.rot ORDER BY x.ord) ELSE '' END AS k, x.v
        FROM (
          SELECT replace(replace(CASE WHEN j.categoria_fornecedor_id IS NOT NULL AND cf.id IS NULL THEN '(cadastro não encontrado)' ELSE cf.nome END, chr(183), '-'), '|', '/') AS rot, jsonb_build_object('Tipo', 'Fornecedor') AS v, j.categoria_fornecedor_id::text AS ord
            FROM public.empresa_categorias_fornecedor j
            LEFT JOIN public.categorias_fornecedor cf ON cf.id = j.categoria_fornecedor_id AND coalesce(cf.tenant_id, v_tenant) = v_tenant
           WHERE j.empresa_id = v_id
          UNION ALL
          SELECT replace(replace(CASE WHEN j.categoria_terceirizado_id IS NOT NULL AND ct.id IS NULL THEN '(cadastro não encontrado)' ELSE ct.nome END, chr(183), '-'), '|', '/'), jsonb_build_object('Tipo', 'Serviço'), j.categoria_terceirizado_id::text
            FROM public.empresa_categorias_servico j
            LEFT JOIN public.categorias_terceirizado ct ON ct.id = j.categoria_terceirizado_id AND coalesce(ct.tenant_id, v_tenant) = v_tenant
           WHERE j.empresa_id = v_id
        ) x
    ) q;
  ELSIF _tipo = 'mix_padrao' THEN
    SELECT coalesce(jsonb_object_agg(q.k, q.v), '{}'::jsonb) INTO v_out FROM (
      SELECT x.rot || CASE WHEN count(*) OVER (PARTITION BY x.rot) > 1 THEN ' #' || row_number() OVER (PARTITION BY x.rot ORDER BY x.ord) ELSE '' END AS k, x.v
        FROM (
          SELECT coalesce(ml.linha_id::text, '') || '|' || lpad(coalesce(ml.ordem, 0)::text, 9, '0') AS ord,
                 replace(replace(coalesce(CASE WHEN ml.linha_id IS NOT NULL AND l.id IS NULL THEN '(cadastro não encontrado)' ELSE l.nome END, 'Sem linha'), chr(183), '-'), '|', '/') AS rot,
                 jsonb_build_object('Modelos', ml.num_modelos, 'À parte', ml.a_parte, 'Prof./cor', ml.prof_cor, 'Cores', ml.cores, 'Preço mínimo', ml.preco_min::float8, 'Preço máximo', ml.preco_max::float8) AS v
            FROM public.mix_padrao_linhas ml
            LEFT JOIN public.linhas l ON l.id = ml.linha_id AND coalesce(l.tenant_id, v_tenant) = v_tenant
           WHERE ml.padrao_id = v_id
        ) x
    ) q;
  ELSIF _tipo = 'colecao_pv' THEN
    SELECT coalesce(jsonb_object_agg(q.k, q.v), '{}'::jsonb) INTO v_out FROM (
      SELECT x.rot || CASE WHEN count(*) OVER (PARTITION BY x.rot) > 1 THEN ' #' || row_number() OVER (PARTITION BY x.rot ORDER BY x.ord) ELSE '' END AS k, x.v
        FROM (
          SELECT coalesce(ci.subcolecao_id::text, '') || '|' || coalesce(ci.linha_id::text, '') || '|' || lpad(coalesce(ci.ordem, 0)::text, 9, '0') AS ord,
                 replace(replace(coalesce(CASE WHEN ci.subcolecao_id IS NOT NULL AND cs.id IS NULL THEN '(cadastro não encontrado)' ELSE cs.nome END, 'Coleção') || ' / ' || coalesce(CASE WHEN ci.linha_id IS NOT NULL AND l.id IS NULL THEN '(cadastro não encontrado)' ELSE l.nome END, 'Sem linha'), chr(183), '-'), '|', '/') AS rot,
                 jsonb_build_object('À parte', ci.a_parte, 'Prof./cor', ci.prof_cor, 'Cores', ci.cores, 'Preço mínimo', ci.preco_min::float8, 'Preço máximo', ci.preco_max::float8, 'Semanas', ci.qtd_semanas) AS v
            FROM public.colecao_pv_itens ci
            LEFT JOIN public.colecao_subcolecoes cs ON cs.id = ci.subcolecao_id AND coalesce(cs.tenant_id, v_tenant) = v_tenant
            LEFT JOIN public.linhas l ON l.id = ci.linha_id AND coalesce(l.tenant_id, v_tenant) = v_tenant
           WHERE ci.colecao_id = v_id
        ) x
    ) q;
  END IF;
  RETURN v_out;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  BEGIN
    INSERT INTO public.audit_falhas (tabela, operacao, sqlstate, mensagem, user_id)
    VALUES ('secao_' || coalesce(_tipo, '?'), 'FOTO', v_sqlstate, left(v_msg, 500), auth.uid());
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NULL;
END
$function$;

CREATE OR REPLACE FUNCTION public._audit_secao_registrar(_tipo text, _chave jsonb, _antes jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid := nullif(_chave ->> 'id', '')::uuid;
  v_depois jsonb;
  v_ent text;
  v_tab text;
  v_rid uuid;
  v_tenant uuid;
  v_tit text;
  v_dados jsonb := '{}'::jsonb;
  v_n_add int := 0;
  v_n_del int := 0;
  v_n_alt int := 0;
  v_partes text[] := ARRAY[]::text[];
  v_mudou boolean;
  k text;
  f text;
  a jsonb;
  d jsonb;
  va jsonb;
  vd jsonb;
  v_msg text;
  v_sqlstate text;
BEGIN
  -- Compara a foto de ANTES (a que o Salvar tirou) com a de DEPOIS e grava UM registro `editou` por Salvar, so se alguma linha mudou: linha acrescentada, tirada ou com campo diferente (de -> para).
  -- Foto de antes nula (a foto falhou) = nao grava nada. Nao critico: se falhar, o Salvar segue e a falha vai para audit_falhas.
  IF _antes IS NULL THEN
    RETURN;
  END IF;
  v_depois := public._audit_secao_foto(_tipo, _chave);
  IF v_depois IS NULL OR v_depois = _antes THEN
    RETURN;
  END IF;
  IF _tipo = 'markup' THEN
    v_ent := 'Markup'; v_tab := 'markup_arquitetura';
    v_rid := coalesce(nullif(_chave ->> 'subcolecao_id', '')::uuid, nullif(_chave ->> 'colecao_id', '')::uuid);
    v_tenant := (_chave ->> 'tenant')::uuid;
    v_tit := 'o markup (' || coalesce(_chave ->> 'nivel', '?') || ')';
  ELSIF _tipo = 'armario' THEN
    v_ent := 'Itens do Armário'; v_tab := 'armarios'; v_rid := v_id;
    SELECT a.tenant_id, 'os itens do armário "' || a.nome || '"' INTO v_tenant, v_tit FROM public.armarios a WHERE a.id = v_id;
  ELSIF _tipo = 'otb_semanas' THEN
    v_ent := 'Semanas do OTB'; v_tab := 'colecoes'; v_rid := v_id;
    SELECT c.tenant_id, 'as semanas e a distribuição da coleção "' || c.nome || '"' INTO v_tenant, v_tit FROM public.colecoes c WHERE c.id = v_id;
  ELSIF _tipo = 'artigo_cat' THEN
    v_ent := 'Categorias do Tecido'; v_tab := 'artigos'; v_rid := v_id;
    SELECT a.tenant_id, 'as categorias do tecido "' || a.nome || '"' INTO v_tenant, v_tit FROM public.artigos a WHERE a.id = v_id;
  ELSIF _tipo = 'empresa_cat' THEN
    v_ent := 'Categorias da Empresa'; v_tab := 'empresas'; v_rid := v_id;
    SELECT e.tenant_id, 'as categorias da empresa "' || coalesce(e.nome_fantasia, '?') || '"' INTO v_tenant, v_tit FROM public.empresas e WHERE e.id = v_id;
  ELSIF _tipo = 'mix_padrao' THEN
    v_ent := 'Linhas do Padrão do Mix'; v_tab := 'mix_padroes'; v_rid := v_id;
    SELECT mp.tenant_id, 'as linhas do padrão do mix "' || coalesce(mp.nome, '?') || '"' INTO v_tenant, v_tit FROM public.mix_padroes mp WHERE mp.id = v_id;
  ELSIF _tipo = 'colecao_pv' THEN
    v_ent := 'Poder de Venda'; v_tab := 'colecoes'; v_rid := v_id;
    SELECT c.tenant_id, 'os itens de poder de venda da coleção "' || coalesce(c.nome, '?') || '"' INTO v_tenant, v_tit FROM public.colecoes c WHERE c.id = v_id;
  ELSE
    RETURN;
  END IF;
  IF v_tenant IS NULL THEN
    RETURN;
  END IF;
  FOR k IN SELECT u.x FROM (SELECT jsonb_object_keys(_antes) AS x UNION SELECT jsonb_object_keys(v_depois)) u ORDER BY 1 LOOP
    a := _antes -> k;
    d := v_depois -> k;
    IF a IS NULL THEN
      v_n_add := v_n_add + 1;
      v_dados := v_dados || jsonb_build_object(k || ' · Status', jsonb_build_object('de', 'null'::jsonb, 'para', 'acrescentado'));
      FOR f IN SELECT jsonb_object_keys(d) ORDER BY 1 LOOP
        IF nullif(d -> f, 'null'::jsonb) IS NOT NULL THEN
          v_dados := v_dados || jsonb_build_object(k || ' · ' || f, jsonb_build_object('de', 'null'::jsonb, 'para', d -> f));
        END IF;
      END LOOP;
    ELSIF d IS NULL THEN
      v_n_del := v_n_del + 1;
      v_dados := v_dados || jsonb_build_object(k || ' · Status', jsonb_build_object('de', 'na lista', 'para', 'tirado'));
      FOR f IN SELECT jsonb_object_keys(a) ORDER BY 1 LOOP
        IF nullif(a -> f, 'null'::jsonb) IS NOT NULL THEN
          v_dados := v_dados || jsonb_build_object(k || ' · ' || f, jsonb_build_object('de', a -> f, 'para', 'null'::jsonb));
        END IF;
      END LOOP;
    ELSE
      v_mudou := false;
      FOR f IN SELECT z.u FROM (SELECT jsonb_object_keys(a) AS u UNION SELECT jsonb_object_keys(d)) z ORDER BY 1 LOOP
        va := nullif(a -> f, 'null'::jsonb);
        vd := nullif(d -> f, 'null'::jsonb);
        IF va IS DISTINCT FROM vd THEN
          v_dados := v_dados || jsonb_build_object(k || ' · ' || f, jsonb_build_object('de', coalesce(va, 'null'::jsonb), 'para', coalesce(vd, 'null'::jsonb)));
          v_mudou := true;
        END IF;
      END LOOP;
      IF v_mudou THEN
        v_n_alt := v_n_alt + 1;
      END IF;
    END IF;
  END LOOP;
  IF v_dados = '{}'::jsonb THEN
    RETURN;
  END IF;
  IF v_n_add > 0 THEN
    v_partes := v_partes || (v_n_add || CASE WHEN v_n_add = 1 THEN ' acrescentado' ELSE ' acrescentados' END);
  END IF;
  IF v_n_del > 0 THEN
    v_partes := v_partes || (v_n_del || CASE WHEN v_n_del = 1 THEN ' tirado' ELSE ' tirados' END);
  END IF;
  IF v_n_alt > 0 THEN
    v_partes := v_partes || (v_n_alt || CASE WHEN v_n_alt = 1 THEN ' alterado' ELSE ' alterados' END);
  END IF;
  PERFORM public._audit_acao('editou', v_ent, v_tab, v_rid, v_tenant, 'Alterou ' || v_tit || ': ' || array_to_string(v_partes, ', '), v_dados, false);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  BEGIN
    INSERT INTO public.audit_falhas (tabela, operacao, sqlstate, mensagem, user_id, tenant_id)
    VALUES (coalesce(v_tab, 'secao'), 'SECAO', v_sqlstate, left(v_msg, 500), auth.uid(), v_tenant);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN;
END
$function$;

REVOKE EXECUTE ON FUNCTION public._audit_perms_snap(text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_perms_snap(text,uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_perms_dif(jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_perms_dif(jsonb,jsonb) TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_oc_itens_foto(text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_oc_itens_foto(text,uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_oc_itens_registrar(text,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_oc_itens_registrar(text,uuid,jsonb) TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_oc_itens_excluida(text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_oc_itens_excluida(text,uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_secao_foto(text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_secao_foto(text,jsonb) TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_secao_registrar(text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_secao_registrar(text,jsonb,jsonb) TO service_role;

-- as 22 funcoes trocadas (CREATE OR REPLACE preserva a ACL; salvar_mix_padrao/salvar_colecao_pv ganham REVOKE PUBLIC/anon explicito)
CREATE OR REPLACE FUNCTION public.set_user_permissions(_user_id uuid, _tenant_id uuid, _perms jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_papel uuid; v_antes jsonb; v_depois jsonb; v_dif jsonb; v_nome text; v_sil text; v_mais int; v_menos int; v_muda int;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;

  -- Authz: super_admin escolhe a loja (_tenant_id); tenant_admin só a própria.
  IF public.is_super_admin() THEN
    v_tenant := _tenant_id;
  ELSIF public.is_tenant_admin() THEN
    v_tenant := public.get_user_tenant_id();
  ELSE
    RAISE EXCEPTION 'Sem permissão para gerenciar permissões';
  END IF;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Loja não informada'; END IF;

  -- Alvo tem que ser da loja resolvida.
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = _user_id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Usuário não pertence à loja';
  END IF;

  SELECT papel_id INTO v_papel FROM public.users WHERE id = _user_id;

  -- [preco delegacao] "nao da o que nao tem": tenant_admin so concede/retira preco (ver/editar) se ELE proprio tem EDITAR daquela chave de preco
  -- (_pode_editar_preco habilita conceder Leitor e Editor; super admin sempre). Compara o desejado com o que o ALVO tem hoje (efetivo): linha de preco
  -- inalterada passa (editar OUTRA tela de quem ja tem preco nao e bloqueado). 42501 'preco_sem_delegacao: <chave>' (ASCII).
  PERFORM public._exige_delegacao_preco(
    (SELECT coalesce(jsonb_agg(jsonb_build_object('pagina', e.pagina, 'pode_ver', e.pode_ver, 'pode_editar', e.pode_editar)), '[]'::jsonb)
       FROM public._perm_efetiva(_user_id) e),
    _perms);

  -- Substitui atomicamente as exceções do usuário. DELETE e INSERT são statements SEPARADOS
  -- (mesma txn) — NÃO um CTE `WITH _del AS (DELETE…) INSERT…`: nesse formato o snapshot do
  -- comando não garante que o DELETE seja visível ao INSERT, colidindo com o índice único
  -- (user_id,pagina) quando a linha já existia. (Bug pego no teste txn; o set original também
  -- usava 2 statements.)
  -- [auditoria global, D6/D7] o DELETE + INSERT abaixo apaga e regrava as linhas do usuario: vira UM registro de secao (no fim), nao 1 linha de gatilho por pagina.
  -- A foto de ANTES, e o gatilho de user_permissions calado SO aqui dentro (o valor de antes da chave volta no fim).
  v_antes := public._audit_perms_snap('usuario', _user_id);
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN 'user_permissions' ELSE v_sil || ',user_permissions' END, true);
  DELETE FROM public.user_permissions WHERE user_id = _user_id;

  INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar)
  WITH incoming AS (
    SELECT p->>'pagina' AS pagina,
           COALESCE((p->>'pode_ver')::boolean, false) AS pode_ver,
           COALESCE((p->>'pode_editar')::boolean, false) AS pode_editar
    FROM jsonb_array_elements(COALESCE(_perms, '[]'::jsonb)) p
    WHERE NULLIF(p->>'pagina','') IS NOT NULL
      AND (COALESCE((p->>'pode_ver')::boolean, false) OR COALESCE((p->>'pode_editar')::boolean, false))
  ),
  -- Papel do usuário (base). Se não há papel, vazio → todo o incoming vira exceção (= comport. antigo).
  base AS (
    SELECT pp.pagina, pp.pode_ver, pp.pode_editar
    FROM public.papel_permissoes pp
    WHERE v_papel IS NOT NULL AND pp.papel_id = v_papel
  ),
  -- União das páginas tocadas nos dois lados. Uma página que o papel concede mas o cliente
  -- NÃO marcou precisa virar exceção NEGATIVA (linha com ver=false/editar=false) — senão o
  -- COALESCE de _perm_efetiva herdaria o papel de volta. Guardamos essas como linha explícita.
  keys AS (
    SELECT pagina FROM incoming UNION SELECT pagina FROM base
  ),
  resolved AS (
    SELECT k.pagina,
           COALESCE(i.pode_ver, false)    AS pode_ver,
           COALESCE(i.pode_editar, false) AS pode_editar,
           COALESCE(b.pode_ver, false)    AS base_ver,
           COALESCE(b.pode_editar, false) AS base_editar
    FROM keys k
    LEFT JOIN incoming i ON i.pagina = k.pagina
    LEFT JOIN base b     ON b.pagina = k.pagina
  ),
  -- Exceção = onde o desejado DIVERGE do papel. (Sem papel, base_* é false → tudo que é
  -- verdadeiro no cliente diverge, reproduzindo o insert-tudo antigo.)
  delta AS (
    SELECT pagina, pode_ver, pode_editar
    FROM resolved
    WHERE pode_ver IS DISTINCT FROM base_ver OR pode_editar IS DISTINCT FROM base_editar
  )
  SELECT _user_id, v_tenant, pagina, pode_ver, pode_editar FROM delta;

  -- [auditoria global] devolve a chave, tira a foto de DEPOIS e grava UM registro CRITICO (a falha em registrar RECUSA a funcao inteira: auditoria_obrigatoria). Sem mudanca = sem registro.
  PERFORM set_config('app.audit_silencio', v_sil, true);
  v_depois := public._audit_perms_snap('usuario', _user_id);
  v_dif := public._audit_perms_dif(v_antes, v_depois);
  IF v_dif <> '{}'::jsonb THEN
    SELECT count(*) FILTER (WHERE e.value ->> 'de' = 'sem acesso'),
           count(*) FILTER (WHERE e.value ->> 'para' = 'sem acesso'),
           count(*) FILTER (WHERE e.value ->> 'de' <> 'sem acesso' AND e.value ->> 'para' <> 'sem acesso')
      INTO v_mais, v_menos, v_muda FROM jsonb_each(v_dif) e;
    -- o nome so de usuario DESTA loja (a do registro); fora dela = o rotulo fixo, nunca o nome de outra loja
    SELECT coalesce(nome, email) INTO v_nome FROM public.users WHERE id = _user_id AND tenant_id = v_tenant;
    PERFORM public._audit_acao('editou', 'Permissões de Usuário', 'user_permissions', _user_id, v_tenant,
      'Alterou permissões de ' || coalesce(v_nome, '(cadastro não encontrado)') || ': +' || v_mais || ', -' || v_menos || CASE WHEN v_muda > 0 THEN ', ~' || v_muda ELSE '' END,
      v_dif, true);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.salvar_papel(_id uuid, _tenant_id uuid, _nome text, _descricao text, _perms jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_id uuid; v_nome text; v_novo boolean := (_id IS NULL); v_nome_ant text; v_desc_ant text; v_desc text; v_antes jsonb; v_depois jsonb; v_dif jsonb; v_dados jsonb; v_sil text; v_mais int; v_menos int; v_muda int;
BEGIN
  v_tenant := public._papel_tenant_autorizado(_tenant_id);
  v_nome := nullif(btrim(_nome), '');
  IF v_nome IS NULL THEN RAISE EXCEPTION 'Informe o nome do papel.' USING ERRCODE = 'P0001'; END IF;

  -- [auditoria global, D6/D7] salvar o papel grava o papel (no lugar) E apaga e regrava as paginas dele: vira UM registro (no fim). Os gatilhos de papeis e papel_permissoes ficam calados SO aqui dentro.
  v_desc := nullif(btrim(_descricao), '');
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN 'papeis,papel_permissoes' ELSE v_sil || ',papeis,papel_permissoes' END, true);
  IF _id IS NOT NULL THEN
    SELECT p.nome, p.descricao INTO v_nome_ant, v_desc_ant FROM public.papeis p WHERE p.id = _id AND p.tenant_id = v_tenant;
    v_antes := public._audit_perms_snap('papel', _id);
  ELSE
    v_antes := '{}'::jsonb;
  END IF;

  IF _id IS NULL THEN
    INSERT INTO public.papeis (tenant_id, nome, descricao)
    VALUES (v_tenant, v_nome, nullif(btrim(_descricao), ''))
    RETURNING id INTO v_id;
  ELSE
    -- Alvo tem que ser da loja resolvida (impede editar papel de outra loja).
    IF NOT EXISTS (SELECT 1 FROM public.papeis WHERE id = _id AND tenant_id = v_tenant) THEN
      RAISE EXCEPTION 'Papel não encontrado nesta loja';
    END IF;
    UPDATE public.papeis
       SET nome = v_nome, descricao = nullif(btrim(_descricao), '')
     WHERE id = _id AND tenant_id = v_tenant;
    v_id := _id;
  END IF;

  -- [preco delegacao] mesma trava de set_user_permissions: tenant_admin so concede/retira preco que ele proprio tem (compara com o papel hoje).
  PERFORM public._exige_delegacao_preco(
    (SELECT coalesce(jsonb_agg(jsonb_build_object('pagina', pp.pagina, 'pode_ver', pp.pode_ver, 'pode_editar', pp.pode_editar)), '[]'::jsonb)
       FROM public.papel_permissoes pp WHERE pp.papel_id = v_id),
    _perms);

  -- Substitui as permissões do papel atomicamente (delete + insert), como set_user_permissions.
  DELETE FROM public.papel_permissoes WHERE papel_id = v_id;
  INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar)
  SELECT v_id, v_tenant, p->>'pagina',
         COALESCE((p->>'pode_ver')::boolean, false),
         COALESCE((p->>'pode_editar')::boolean, false)
  FROM jsonb_array_elements(COALESCE(_perms, '[]'::jsonb)) p
  WHERE NULLIF(p->>'pagina','') IS NOT NULL
    AND (COALESCE((p->>'pode_ver')::boolean, false) OR COALESCE((p->>'pode_editar')::boolean, false));

  -- [auditoria global] devolve a chave e grava UM registro CRITICO: papel novo = `criou`; papel existente = `editou` so se mudou nome, descricao ou paginas.
  PERFORM set_config('app.audit_silencio', v_sil, true);
  v_depois := public._audit_perms_snap('papel', v_id);
  v_dif := public._audit_perms_dif(v_antes, v_depois);
  v_dados := v_dif;
  IF v_novo OR v_nome_ant IS DISTINCT FROM v_nome THEN
    v_dados := v_dados || jsonb_build_object('Nome', jsonb_build_object('de', v_nome_ant, 'para', v_nome));
  END IF;
  IF (v_novo AND v_desc IS NOT NULL) OR (NOT v_novo AND v_desc_ant IS DISTINCT FROM v_desc) THEN
    v_dados := v_dados || jsonb_build_object('Descrição', jsonb_build_object('de', v_desc_ant, 'para', v_desc));
  END IF;
  IF v_dados <> '{}'::jsonb THEN
    SELECT count(*) FILTER (WHERE e.value ->> 'de' = 'sem acesso'),
           count(*) FILTER (WHERE e.value ->> 'para' = 'sem acesso'),
           count(*) FILTER (WHERE e.value ->> 'de' <> 'sem acesso' AND e.value ->> 'para' <> 'sem acesso')
      INTO v_mais, v_menos, v_muda FROM jsonb_each(v_dif) e;
    PERFORM public._audit_acao(CASE WHEN v_novo THEN 'criou' ELSE 'editou' END, 'Papel', 'papeis', v_id, v_tenant,
      CASE WHEN v_novo THEN 'Criou o papel "' ELSE 'Alterou o papel "' END || v_nome || '"'
        || CASE WHEN v_dif <> '{}'::jsonb THEN ': +' || v_mais || ', -' || v_menos || CASE WHEN v_muda > 0 THEN ', ~' || v_muda ELSE '' END ELSE '' END,
      v_dados, true);
  END IF;
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'Já existe um papel com este nome nesta loja.' USING ERRCODE = 'P0001';
END;
$function$;

CREATE OR REPLACE FUNCTION public.aprovar_servico_mo(_modelo_id uuid, _linha_id uuid, _aprovado boolean, _motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  -- F5-3 Task 3: estado ANTERIOR da linha (para o evento "Mao de obra")
  v_aud_ok boolean := false; v_aud_a boolean; v_aud_m text; v_aud_s text; v_aud_tenant uuid;
  v_aud_de text; v_aud_para text;
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  -- F5-3 Task 3: fotografa a linha ANTES de decidir (aprovado, motivo, servico). Falha na captura = sem evento.
  BEGIN
    SELECT x.aprovado, x.motivo_reprovacao,
           CASE WHEN x.categoria_terceirizado_id IS NULL THEN 'Geral (legado)' WHEN c.id IS NULL THEN '(cadastro não encontrado)' ELSE c.nome END,
           (SELECT mm.tenant_id FROM public.modelos mm WHERE mm.id = _modelo_id)
      INTO v_aud_a, v_aud_m, v_aud_s, v_aud_tenant
      FROM public.modelo_servico_mo x
      LEFT JOIN public.categorias_terceirizado c ON c.id = x.categoria_terceirizado_id
        AND coalesce(c.tenant_id, (SELECT mm.tenant_id FROM public.modelos mm WHERE mm.id = _modelo_id)) = (SELECT mm.tenant_id FROM public.modelos mm WHERE mm.id = _modelo_id)
     WHERE x.id = _linha_id AND x.modelo_id = _modelo_id;
    v_aud_ok := FOUND;
  EXCEPTION WHEN OTHERS THEN
    v_aud_ok := false;
  END;
  PERFORM public._aprovar_servico_mo_core(_modelo_id, _linha_id, _aprovado, _motivo);
  -- F5-3 Task 3: 1 evento "Mao de obra": "{servico}: aprovado/reprovado" (so se a decisao mudou). Protegido: nunca derruba o aprovar.
  BEGIN
    IF v_aud_ok AND v_aud_tenant IS NOT NULL THEN
      v_aud_de   := CASE WHEN v_aud_a IS TRUE THEN 'aprovado' WHEN v_aud_a IS FALSE THEN 'reprovado' ELSE 'pendente' END;
      v_aud_para := CASE WHEN _aprovado IS TRUE THEN 'aprovado' WHEN _aprovado IS FALSE THEN 'reprovado' ELSE 'pendente' END;
      IF v_aud_de IS DISTINCT FROM v_aud_para OR (_aprovado IS FALSE AND v_aud_m IS DISTINCT FROM _motivo) THEN
        -- [auditoria global] o MESMO registro de antes (mesmo card, loja, entidade, tabela e dados), agora com o VERBO e o nome do servico na descricao; _audit_acao SUBSTITUI _audit_evento_secao (nunca soma).
        PERFORM public._audit_acao(CASE v_aud_para WHEN 'aprovado' THEN 'aprovou' WHEN 'reprovado' THEN 'reprovou' ELSE 'editou' END,
          'Mão de obra', 'modelo_servico_mo', _modelo_id, v_aud_tenant,
          CASE v_aud_para WHEN 'aprovado' THEN 'Aprovou "' || v_aud_s || '"' WHEN 'reprovado' THEN 'Reprovou "' || v_aud_s || '"' ELSE 'Voltou a pendente "' || v_aud_s || '"' END,
          jsonb_build_object(v_aud_s || ': ' || v_aud_para,
            jsonb_strip_nulls(jsonb_build_object('de', v_aud_de, 'para', v_aud_para,
                                                 'motivo', CASE WHEN _aprovado IS FALSE THEN _motivo END))));
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o aprovar
  END;
END $function$;

CREATE OR REPLACE FUNCTION public.reprocessar_faltas_corte(_variante uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_lista uuid[];
  v_var uuid;
  r jsonb;
  v_proc int := 0;
  v_cads int := 0;
  v_metros numeric := 0;
  v_malf int := 0;
  v_adiadas int := 0;
  v_erros int := 0;
  v_restam int := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_tenant_admin() OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Apenas o administrador da loja pode reprocessar as faltas do corte.' USING ERRCODE = '42501';
  END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant IS NULL OR v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant — operação não permitida.' USING ERRCODE = '42501';
  END IF;
  IF _variante IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido vt WHERE vt.id = _variante AND vt.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Variante de tecido não encontrada nesta loja.' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('corte_tenant:' || v_tenant::text));

  SELECT COALESCE(array_agg(DISTINCT ctv.variante_tecido_id), ARRAY[]::uuid[]) INTO v_lista
    FROM public.cad cd
    JOIN public.cad_tecidos ct ON ct.cad_id = cd.id
    JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
   WHERE cd.tenant_id = v_tenant AND cd.enviado_corte
     AND (CASE WHEN jsonb_typeof(cd.deficit_corte) = 'array' THEN jsonb_array_length(cd.deficit_corte) > 0 ELSE false END)
     AND ctv.variante_tecido_id IS NOT NULL
     AND (_variante IS NULL OR ctv.variante_tecido_id = _variante);

  FOREACH v_var IN ARRAY v_lista LOOP
    BEGIN
      r := public._completar_deficit_corte_variante(v_tenant, v_var);
    EXCEPTION WHEN OTHERS THEN
      v_erros := v_erros + 1;
      RAISE WARNING 'reprocessar_faltas_corte: variante % com erro (%: %)', v_var, SQLSTATE, SQLERRM;
      CONTINUE;
    END;
    IF COALESCE((r->>'adiado')::boolean, false) OR COALESCE((r->>'ocupado')::boolean, false) THEN
      v_adiadas := v_adiadas + 1;
    ELSE
      v_proc := v_proc + 1;
    END IF;
    v_cads := v_cads + COALESCE((r->>'cads')::int, 0);
    v_metros := v_metros + COALESCE((r->>'metros')::numeric, 0);
    v_malf := v_malf + COALESCE((r->>'malformadas')::int, 0);
  END LOOP;

  SELECT count(*) INTO v_restam
    FROM public.cad cd
   WHERE cd.tenant_id = v_tenant AND cd.enviado_corte
     AND (CASE WHEN jsonb_typeof(cd.deficit_corte) = 'array' THEN jsonb_array_length(cd.deficit_corte) > 0 ELSE false END)
     AND (_variante IS NULL OR EXISTS (SELECT 1 FROM public.cad_tecidos ct
                                         JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
                                        WHERE ct.cad_id = cd.id AND ctv.variante_tecido_id = _variante));

  -- [auditoria global] 1 registro-resumo de quem reprocessou (as linhas de cad que o reprocesso mexer saem pelo gatilho de cad, como antes)
  -- (so quando mexeu em algo: tudo em zero nao deixa registro)
  IF COALESCE(array_length(v_lista, 1), 0) > 0 OR v_proc > 0 OR v_cads > 0 OR v_metros <> 0 OR v_adiadas > 0 OR v_erros > 0 THEN
    PERFORM public._audit_acao('editou', 'Faltas do corte', 'cad', NULL, v_tenant, 'Reprocessou as faltas do corte',
      jsonb_build_object('Variantes', jsonb_build_object('para', COALESCE(array_length(v_lista, 1), 0)),
                         'Processadas', jsonb_build_object('para', v_proc),
                         'Cads', jsonb_build_object('para', v_cads),
                         'Metros', jsonb_build_object('para', round(v_metros, 4)),
                         'Adiadas', jsonb_build_object('para', v_adiadas),
                         'Erros', jsonb_build_object('para', v_erros),
                         'Cads com falta', jsonb_build_object('para', v_restam)));
  END IF;
  RETURN jsonb_build_object(
    'variantes', COALESCE(array_length(v_lista, 1), 0),
    'processadas', v_proc,
    'cads', v_cads,
    'metros', round(v_metros, 4),
    'malformadas', v_malf,
    'adiadas', v_adiadas,
    'erros', v_erros,
    'cads_com_falta', v_restam);
END;
$function$;

CREATE OR REPLACE FUNCTION public.integracao_gerar_json_confirmar(_acesso_id uuid, _entrega jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public._integracao_exige(true);
  v_ver boolean := public._pode_ver_custos();
  v_reserva public.integracao_acessos%ROWTYPE;
  v_reservados uuid[];
  v_produtos jsonb;
  v_ids uuid[];
  v_conf jsonb := '[]'::jsonb;
  v_conf_ids uuid[] := '{}'::uuid[];
  v_novos integer := 0;
  v_relidos integer := 0;
  v_agora timestamptz := now();
  v_desc integer;
  v_aus integer;
  r record;
BEGIN
  -- Gerar JSON, fase 2 (ESPELHO de _integracao_confirmar). So a reserva MANUAL desta loja, deste usuario, ainda reservada e
  -- com menos de 10 min (pega retry, reserva de outro usuario/loja, de chave da API e reserva velha).
  SELECT * INTO v_reserva FROM public.integracao_acessos a
   WHERE a.id = _acesso_id AND a.tenant_id = v_tenant AND a.chave_id IS NULL AND a.modo = 'manual' AND a.status = 'reservado'
     AND a.detalhe ->> 'usuario_id' = auth.uid()::text AND a.criado_em > now() - interval '10 minutes'
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'parametro_invalido', 'confirmados', '[]'::jsonb);
  END IF;
  -- mesma validacao do _integracao_confirmar (sem 22P02/22023 cru); _entrega tem de ser objeto
  IF _entrega IS NULL OR jsonb_typeof(_entrega) <> 'object'
     OR (_entrega ? 'produtos' AND jsonb_typeof(_entrega -> 'produtos') <> 'array') THEN
    RETURN jsonb_build_object('status', 'parametro_invalido', 'confirmados', '[]'::jsonb);
  END IF;
  v_produtos := coalesce(_entrega -> 'produtos', '[]'::jsonb);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_produtos) AS e(x)
              WHERE jsonb_typeof(e.x) IS DISTINCT FROM 'object'
                 OR jsonb_typeof(e.x -> 'modelo_id') IS DISTINCT FROM 'string'
                 OR NOT (e.x ->> 'modelo_id' ~* '^(\{[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}|[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})$')) THEN
    RETURN jsonb_build_object('status', 'parametro_invalido', 'confirmados', '[]'::jsonb);
  END IF;
  -- contadores das fotos: so numero inteiro em faixa conta; o resto vira 0 (sem 22P02/22003 cru)
  v_desc := CASE WHEN jsonb_typeof(_entrega -> 'fotos_descartadas') = 'number'
                 THEN CASE WHEN (_entrega ->> 'fotos_descartadas')::numeric BETWEEN 0 AND 2147483647
                           THEN trunc((_entrega ->> 'fotos_descartadas')::numeric)::integer ELSE 0 END
                 ELSE 0 END;
  v_aus := CASE WHEN jsonb_typeof(_entrega -> 'fotos_ausentes') = 'number'
                THEN CASE WHEN (_entrega ->> 'fotos_ausentes')::numeric BETWEEN 0 AND 2147483647
                          THEN trunc((_entrega ->> 'fotos_ausentes')::numeric)::integer ELSE 0 END
                ELSE 0 END;
  -- so os ids RESERVADOS na fase 1 (entrega INTERSECAO reserva)
  v_reservados := ARRAY(SELECT t.x::uuid FROM jsonb_array_elements_text(coalesce(v_reserva.detalhe -> 'produtos', '[]'::jsonb)) AS t(x));
  v_ids := ARRAY(SELECT DISTINCT (e.x ->> 'modelo_id')::uuid
                   FROM jsonb_array_elements(v_produtos) AS e(x)
                  WHERE (e.x ->> 'modelo_id')::uuid = ANY(v_reservados)
                  ORDER BY 1);
  PERFORM 1 FROM public.integracao_produtos ip
   WHERE ip.modelo_id = ANY(v_ids) AND ip.tenant_id = v_tenant ORDER BY ip.modelo_id FOR UPDATE;
  FOR r IN
    SELECT DISTINCT ON (ip.modelo_id) ip.id, ip.modelo_id, ip.estado, ip.assinatura, ip.integrado_em, ip.campos,
           e.x ->> 'assinatura' AS ass
      FROM jsonb_array_elements(v_produtos) AS e(x)
      JOIN public.integracao_produtos ip ON ip.modelo_id = (e.x ->> 'modelo_id')::uuid AND ip.tenant_id = v_tenant
     WHERE ip.modelo_id = ANY(v_ids)
     ORDER BY ip.modelo_id
  LOOP
    -- P-75 A conferida de novo (a permissao de custo pode ter caido entre as fases)
    IF 'preco_custo' = ANY(r.campos) AND NOT v_ver THEN
      CONTINUE;
    END IF;
    IF r.estado = 'integravel' AND r.assinatura = r.ass THEN
      UPDATE public.integracao_produtos
         SET estado = 'integrado', integrado_em = v_agora, integrado_chave_id = NULL, rev = rev + 1, atualizado_em = now()
       WHERE id = r.id;
      UPDATE public.integracao_linhas SET integrado_em = v_agora WHERE modelo_id = r.modelo_id;
      PERFORM public._integracao_logar(v_tenant, 'integrado', r.modelo_id,
        jsonb_build_object('manual', true, 'acesso_id', _acesso_id, 'novo', true), NULL::text);
      v_conf := v_conf || jsonb_build_array(jsonb_build_object('modelo_id', r.modelo_id, 'integrado_em', v_agora));
      v_conf_ids := v_conf_ids || r.modelo_id;
      v_novos := v_novos + 1;
    ELSIF r.estado = 'integrado' AND r.assinatura = r.ass THEN
      -- D3: reexportacao - nada muda (estado, integrado_em, rev, linhas); fica registrada no Log
      PERFORM public._integracao_logar(v_tenant, 'integrado', r.modelo_id,
        jsonb_build_object('manual', true, 'acesso_id', _acesso_id, 'reexportacao', true), NULL::text);
      v_conf := v_conf || jsonb_build_array(jsonb_build_object('modelo_id', r.modelo_id, 'integrado_em', r.integrado_em));
      v_conf_ids := v_conf_ids || r.modelo_id;
      v_relidos := v_relidos + 1;
    END IF;
  END LOOP;
  UPDATE public.integracao_acessos
     SET status = 'ok', produtos_entregues = v_novos + v_relidos,
         linhas = (SELECT count(*) FROM public.integracao_linhas l WHERE l.modelo_id = ANY(v_conf_ids)),
         detalhe = detalhe || jsonb_build_object('novos', v_novos, 'relidos', v_relidos,
                     'fotos_descartadas', v_desc, 'fotos_ausentes', v_aus, 'confirmados', to_jsonb(v_conf_ids)),
         concluido_em = now()
   WHERE id = _acesso_id;
  -- [auditoria global] 1 registro de quem gerou o JSON (so se entregou algum produto); o Log da Integracao (integracao_log) segue como esta
  IF v_novos + v_relidos > 0 THEN
    PERFORM public._audit_acao('editou', 'Integração', 'integracao_acessos', _acesso_id, v_tenant,
      'Gerou o JSON da Integração (' || (v_novos + v_relidos) || ' produto(s))',
      jsonb_build_object('Produtos novos', jsonb_build_object('para', v_novos),
                         'Produtos relidos', jsonb_build_object('para', v_relidos),
                         'Fotos descartadas', jsonb_build_object('para', v_desc),
                         'Fotos ausentes', jsonb_build_object('para', v_aus)));
  END IF;
  RETURN jsonb_build_object('status', 'ok', 'confirmados', v_conf, 'novos', v_novos, 'relidos', v_relidos);
END
$function$;

CREATE OR REPLACE FUNCTION public.salvar_plan_tecido_cards(_colecao_id uuid, _arvore jsonb, _rev_base integer, _cards jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_res jsonb;
  v_plan uuid;
  v_antes uuid[];
  v_foto uuid;
  v_tenant uuid;
  v_nome text;
  v_dados jsonb;
begin
  if not public.tenant_module_enabled('criacao') then
    raise exception 'Módulo criacao não habilitado para esta loja' using errcode='42501';
  end if;
  PERFORM public._exige_modulos('otb');  -- [modularidade P-253 A] Plan. Tecido faz parte do OTB
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_plan_tecido.
  PERFORM public._seg_exige_pagina('criacao_plan_tecido');
  -- [auditoria global] o Salvar do Plan. Tecido apaga e regrava a arvore inteira: vira UM registro (cards enviados/pulados, avisos e o numero da foto de seguranca do estado de ANTES).
  -- A foto e a que o core tirou NESTE Salvar (so existe quando o plano ja tinha subcolecoes): a que nao estava na lista de antes. O core valida a loja; aqui so se le.
  SELECT c.tenant_id, c.nome INTO v_tenant, v_nome FROM public.colecoes c WHERE c.id = _colecao_id;
  SELECT pt.id INTO v_plan FROM public.plan_tecido pt WHERE pt.colecao_id = _colecao_id;
  v_antes := ARRAY(SELECT s.id FROM public.plan_tecido_snapshots s WHERE s.plan_id = v_plan);
  v_res := public._salvar_plan_tecido_cards_core(_colecao_id, _arvore, _rev_base, _cards);
  SELECT pt.id INTO v_plan FROM public.plan_tecido pt WHERE pt.colecao_id = _colecao_id;
  IF v_plan IS NOT NULL AND v_tenant IS NOT NULL THEN
    SELECT s.id INTO v_foto FROM public.plan_tecido_snapshots s
     WHERE s.plan_id = v_plan AND NOT (s.id = ANY (v_antes)) ORDER BY s.created_at DESC, s.id LIMIT 1;
    v_dados := jsonb_build_object(
      'Cards enviados', jsonb_build_object('para', CASE WHEN jsonb_typeof(_cards) = 'array' THEN jsonb_array_length(_cards) ELSE 0 END),
      'Cards pulados', jsonb_build_object('para', CASE WHEN jsonb_typeof(v_res -> 'pulados') = 'array' THEN jsonb_array_length(v_res -> 'pulados') ELSE 0 END),
      'Avisos', jsonb_build_object('para', CASE WHEN jsonb_typeof(v_res -> 'avisos') = 'array' THEN jsonb_array_length(v_res -> 'avisos') ELSE 0 END));
    IF v_foto IS NOT NULL THEN
      v_dados := v_dados || jsonb_build_object('Foto de segurança', jsonb_build_object('para', v_foto));
    END IF;
    PERFORM public._audit_acao('salvou', 'Plan. Tecido', 'plan_tecido', v_plan, v_tenant, 'Salvou o Plan. Tecido "' || coalesce(v_nome, '') || '"', v_dados);
  END IF;
  RETURN v_res;
end $function$;

CREATE OR REPLACE FUNCTION public.excluir_loja(_tenant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Apenas super_admin pode excluir uma loja' USING ERRCODE = '42501';
  END IF;
  IF _tenant_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = _tenant_id) THEN
    RAISE EXCEPTION 'Loja não encontrada';
  END IF;
  -- [auditoria global] o MESMO registro de antes (acao 'excluir', entidade Loja, tabela tenants, sem loja), agora gravado por _audit_acao: ganha verbo `excluiu`, origem e autor pelo cabecalho.
  -- CRITICO: se o registro falhar, a exclusao da loja inteira e RECUSADA (auditoria_obrigatoria), como o INSERT direto de antes (que tambem derrubava a funcao).
  PERFORM public._audit_acao('excluiu', 'Loja', 'tenants', _tenant_id, NULL,
    'Excluiu Loja "' || coalesce((SELECT t.nome FROM public.tenants t WHERE t.id = _tenant_id), '') || '"', NULL, true);
  PERFORM public._wipe_tenant_core(_tenant_id, true);
  DELETE FROM public.tenants WHERE id = _tenant_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.excluir_papel(_id uuid, _tenant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_usos int; v_antes jsonb; v_dif jsonb; v_nome text; v_sil text;
BEGIN
  v_tenant := public._papel_tenant_autorizado(_tenant_id);
  IF NOT EXISTS (SELECT 1 FROM public.papeis WHERE id = _id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Papel não encontrado nesta loja';
  END IF;
  -- Guarda: não exclui papel EM USO (sem CASCADE silencioso p/ users.papel_id).
  SELECT count(*) INTO v_usos FROM public.users WHERE papel_id = _id;
  IF v_usos > 0 THEN
    RAISE EXCEPTION '% usuário(s) usam este papel — troque o papel deles antes de excluir.', v_usos
      USING ERRCODE = 'P0001';
  END IF;
  -- [auditoria global, I1] as paginas do papel somem em CASCATA junto com ele: a foto de ANTES, o gatilho de papel_permissoes calado so neste DELETE (nao vira 1 linha por pagina) e,
  -- no fim, 1 registro CRITICO com as paginas que o papel tinha (de -> 'sem acesso'). O cabecalho (papeis) ja tem o registro dele pelo gatilho. Falha ao registrar = a exclusao e recusada.
  v_antes := public._audit_perms_snap('papel', _id);
  SELECT nome INTO v_nome FROM public.papeis WHERE id = _id AND tenant_id = v_tenant;   -- so papel DESTA loja
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN 'papel_permissoes' ELSE v_sil || ',papel_permissoes' END, true);
  DELETE FROM public.papeis WHERE id = _id AND tenant_id = v_tenant; -- papel_permissoes cascateia
  PERFORM set_config('app.audit_silencio', v_sil, true);
  v_dif := public._audit_perms_dif(v_antes, '{}'::jsonb);
  IF v_dif <> '{}'::jsonb THEN
    PERFORM public._audit_acao('excluiu', 'Permissões do Papel', 'papel_permissoes', _id, v_tenant,
      'Excluiu as permissões do papel "' || coalesce(v_nome, '(cadastro não encontrado)') || '": -' || (SELECT count(*) FROM jsonb_object_keys(v_dif)), v_dif, true);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public._markup_arquitetura_salvar_core(_tenant uuid, _nivel text, _colecao_id uuid, _subcolecao_id uuid, _mes_id uuid, _ano_id uuid, _faixas numeric[], _combinacoes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_faixa numeric;
  v_comb  jsonb;
  v_markup numeric;
  v_min numeric;
  v_max numeric;
  v_alvo integer;
  v_n_faixas integer := 0;
  v_n_comb integer := 0;
  v_chave jsonb;
  v_antes jsonb;
BEGIN
  -- escopo coerente
  PERFORM public._markup_valida_escopo(_nivel, _colecao_id, _subcolecao_id, _mes_id, _ano_id);

  -- valida valores das combinacoes ANTES de apagar (tudo ou nada; se algo invalido, nada muda)
  IF _combinacoes IS NOT NULL AND jsonb_typeof(_combinacoes) <> 'array' THEN
    RAISE EXCEPTION 'markup_invalido: combinacoes deve ser um array' USING ERRCODE = 'P0001';
  END IF;
  IF _combinacoes IS NOT NULL THEN
    FOR v_comb IN SELECT * FROM jsonb_array_elements(_combinacoes) LOOP
      v_markup := NULLIF(v_comb->>'markup','')::numeric;
      v_min    := NULLIF(v_comb->>'preco_min','')::numeric;
      v_max    := NULLIF(v_comb->>'preco_max','')::numeric;
      v_alvo   := NULLIF(v_comb->>'modelos_alvo','')::integer;
      IF v_markup IS NOT NULL AND v_markup < 0 THEN
        RAISE EXCEPTION 'markup_invalido: markup deve ser >= 0' USING ERRCODE = 'P0001';
      END IF;
      IF v_alvo IS NOT NULL AND v_alvo < 0 THEN
        RAISE EXCEPTION 'markup_invalido: modelos_alvo deve ser >= 0' USING ERRCODE = 'P0001';
      END IF;
      IF v_min IS NOT NULL AND v_max IS NOT NULL AND v_max < v_min THEN
        RAISE EXCEPTION 'preco_min_maior: preco_max deve ser >= preco_min' USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END IF;

  -- [auditoria global] as faixas e as combinacoes do escopo sao apagadas e regravadas: a foto de ANTES e, no fim, 1 registro com o que mudou (a matriz de preco tem autor)
  v_chave := jsonb_build_object('tenant', _tenant, 'nivel', _nivel, 'colecao_id', _colecao_id, 'subcolecao_id', _subcolecao_id, 'mes_id', _mes_id, 'ano_id', _ano_id);
  v_antes := public._audit_secao_foto('markup', v_chave);

  -- ESTADO COMPLETO por escopo: apaga as linhas daquele escopo+tenant (defesa em profundidade multi-tenant: tenant_id = _tenant).
  DELETE FROM public.markup_arquitetura
   WHERE tenant_id = _tenant
     AND nivel = _nivel
     AND coalesce(colecao_id,    '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_colecao_id,    '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(subcolecao_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_subcolecao_id, '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(mes_id,        '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_mes_id,        '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(ano_id,        '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_ano_id,        '00000000-0000-0000-0000-000000000000'::uuid);

  DELETE FROM public.markup_faixas
   WHERE tenant_id = _tenant
     AND nivel = _nivel
     AND coalesce(colecao_id,    '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_colecao_id,    '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(subcolecao_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_subcolecao_id, '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(mes_id,        '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_mes_id,        '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(ano_id,        '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_ano_id,        '00000000-0000-0000-0000-000000000000'::uuid);

  -- reinsere as faixas (distintas; ignora nulos)
  IF _faixas IS NOT NULL THEN
    FOR v_faixa IN SELECT DISTINCT x FROM unnest(_faixas) AS x WHERE x IS NOT NULL LOOP
      INSERT INTO public.markup_faixas (tenant_id, nivel, colecao_id, subcolecao_id, mes_id, ano_id, valor)
      VALUES (_tenant, _nivel, _colecao_id, _subcolecao_id, _mes_id, _ano_id, v_faixa);
      v_n_faixas := v_n_faixas + 1;
    END LOOP;
  END IF;

  -- reinsere as combinacoes
  IF _combinacoes IS NOT NULL THEN
    FOR v_comb IN SELECT * FROM jsonb_array_elements(_combinacoes) LOOP
      BEGIN
        INSERT INTO public.markup_arquitetura (
          tenant_id, nivel, colecao_id, subcolecao_id, mes_id, ano_id,
          linha_id, grupo_id, categoria_id, subcategoria1_id, categoria_tecido_id, subcategoria_tecido_id,
          markup, preco_min, preco_max, modelos_alvo, ocasiao
        ) VALUES (
          _tenant, _nivel, _colecao_id, _subcolecao_id, _mes_id, _ano_id,
          NULLIF(v_comb->>'linha_id','')::uuid,
          NULLIF(v_comb->>'grupo_id','')::uuid,
          NULLIF(v_comb->>'categoria_id','')::uuid,
          NULLIF(v_comb->>'subcategoria1_id','')::uuid,
          NULLIF(v_comb->>'categoria_tecido_id','')::uuid,
          NULLIF(v_comb->>'subcategoria_tecido_id','')::uuid,
          NULLIF(v_comb->>'markup','')::numeric,
          NULLIF(v_comb->>'preco_min','')::numeric,
          NULLIF(v_comb->>'preco_max','')::numeric,
          NULLIF(v_comb->>'modelos_alvo','')::integer,
          NULLIF(v_comb->>'ocasiao','')
        );
      EXCEPTION WHEN unique_violation THEN
        -- duas combinacoes com a MESMA combinacao de dims no payload (colidem na chave unica do escopo).
        RAISE EXCEPTION 'combinacao_duplicada: dims repetidos no payload' USING ERRCODE = 'P0001';
      END;
      v_n_comb := v_n_comb + 1;
    END LOOP;
  END IF;

  PERFORM public._audit_secao_registrar('markup', v_chave, v_antes);
  RETURN jsonb_build_object('nivel', _nivel, 'faixas', v_n_faixas, 'combinacoes', v_n_comb);
END;
$function$;

CREATE OR REPLACE FUNCTION public._armario_salvar_core(_id uuid, _ano_id uuid, _mes_id uuid, _nome text, _colunas integer, _status text, _itens jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant   uuid := public.get_user_tenant_id();
  v_id       uuid := _id;
  v_cur      record;
  v_nome     text := btrim(coalesce(_nome, ''));
  v_status   text;
  v_colunas  int;
  v_arr      jsonb;
  v_it       jsonb;
  v_i        int := 0;
  v_mod      uuid;
  v_vt       uuid;
  v_pv       uuid;
  v_origem   text;
  v_cor      uuid;
  v_ap       uuid;
  v_achou    boolean;
  v_rows     jsonb := '[]'::jsonb;
  v_chaves   text[] := ARRAY[]::text[];
  v_chave    text;
  v_antes    jsonb := '{}'::jsonb;
BEGIN
  IF v_tenant IS NULL OR v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'armario_sem_loja: usuario sem loja ativa' USING ERRCODE = '42501';
  END IF;
  IF v_nome = '' THEN
    RAISE EXCEPTION 'armario_nome_obrigatorio: informe o nome do armario' USING ERRCODE = 'P0001';
  END IF;
  IF _ano_id IS NULL OR _mes_id IS NULL THEN
    RAISE EXCEPTION 'armario_periodo_obrigatorio: informe o ano e o mes do armario' USING ERRCODE = 'P0001';
  END IF;
  IF _colunas IS NOT NULL AND _colunas NOT BETWEEN 1 AND 12 THEN
    RAISE EXCEPTION 'armario_colunas_invalidas: colunas deve estar entre 1 e 12' USING ERRCODE = 'P0001';
  END IF;
  IF _status IS NOT NULL AND _status NOT IN ('rascunho', 'pronto') THEN
    RAISE EXCEPTION 'armario_status_invalido: o salvar grava rascunho ou pronto (publicar e pela acao de status)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.anos a WHERE a.id = _ano_id AND a.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'armario_periodo_invalido: ano nao encontrado nesta loja' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.meses m WHERE m.id = _mes_id AND m.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'armario_periodo_invalido: mes nao encontrado nesta loja' USING ERRCODE = 'P0001';
  END IF;

  -- lista: NULL / 'null' / [] = vazia (aceita); so ARRAY e valido
  IF _itens IS NULL OR jsonb_typeof(_itens) = 'null' THEN
    v_arr := '[]'::jsonb;
  ELSIF jsonb_typeof(_itens) <> 'array' THEN
    RAISE EXCEPTION 'armario_itens_invalido: itens deve ser uma lista' USING ERRCODE = 'P0001';
  ELSE
    v_arr := _itens;
  END IF;

  -- armario existente: da loja (ANTI-CROSS-TENANT), travado, e NAO publicado
  IF v_id IS NOT NULL THEN
    SELECT a.status, a.colunas INTO v_cur FROM public.armarios a WHERE a.id = v_id AND a.tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'armario_nao_encontrado: armario inexistente ou de outra loja' USING ERRCODE = 'P0001';
    END IF;
    IF v_cur.status = 'publicado' THEN
      RAISE EXCEPTION 'armario_publicado_travado: armario publicado e so-leitura (despublique antes de editar)' USING ERRCODE = 'P0001';
    END IF;
    v_status  := coalesce(_status, v_cur.status);
    v_colunas := coalesce(_colunas, v_cur.colunas);
  ELSE
    v_status  := coalesce(_status, 'rascunho');
    v_colunas := coalesce(_colunas, 5);
  END IF;

  -- itens: valida + deriva o snapshot ANTES de gravar (qualquer recusa desfaz tudo - a funcao e atomica)
  FOR v_it IN SELECT value FROM jsonb_array_elements(v_arr) LOOP
    v_i := v_i + 1;
    IF jsonb_typeof(v_it) <> 'object' THEN
      RAISE EXCEPTION 'armario_item_invalido: item % nao e um objeto', v_i USING ERRCODE = 'P0001';
    END IF;
    BEGIN
      v_mod := nullif(v_it->>'modelo_id', '')::uuid;
      v_vt  := nullif(v_it->>'variante_tecido_id', '')::uuid;
      v_pv  := nullif(v_it->>'produto_variante_id', '')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'armario_item_invalido: item % com id malformado', v_i USING ERRCODE = 'P0001';
    END;
    IF v_mod IS NULL THEN
      RAISE EXCEPTION 'armario_item_invalido: item % sem modelo_id', v_i USING ERRCODE = 'P0001';
    END IF;
    IF v_vt IS NULL AND v_pv IS NULL THEN
      RAISE EXCEPTION 'armario_item_sem_variante: item % sem variante (produto sem cor nao entra no armario)', v_i USING ERRCODE = 'P0001';
    END IF;

    SELECT m.origem::text INTO v_origem FROM public.modelos m WHERE m.id = v_mod AND m.tenant_id = v_tenant;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'armario_item_modelo_invalido: item % com modelo inexistente ou de outra loja', v_i USING ERRCODE = 'P0001';
    END IF;

    -- de-dup (modelo + ponteiro; o ponteiro determina a cor, entao e a mesma tupla de identidade)
    v_chave := v_mod::text || '|' || coalesce(v_vt::text, '') || '|' || coalesce(v_pv::text, '');
    IF v_chave = ANY (v_chaves) THEN
      RAISE EXCEPTION 'armario_item_duplicado: item % repete uma variante ja colocada neste armario', v_i USING ERRCODE = 'P0001';
    END IF;
    v_chaves := v_chaves || v_chave;

    -- deriva a cor do PONTEIRO (a origem do modelo decide qual ponteiro vale)
    v_cor := NULL; v_ap := NULL; v_achou := false;
    IF v_origem = 'revenda' THEN
      IF v_vt IS NOT NULL OR v_pv IS NULL THEN
        RAISE EXCEPTION 'armario_item_variante_invalida: item % - produto de revenda usa produto_variante_id', v_i USING ERRCODE = 'P0001';
      END IF;
      SELECT true, pav.cor_id, pav.cor_apelido_id INTO v_achou, v_cor, v_ap
        FROM public.produto_acabado_variantes pav
        JOIN public.produtos_acabados pa ON pa.id = pav.produto_acabado_id AND pa.tenant_id = v_tenant
       WHERE pav.id = v_pv AND pav.tenant_id = v_tenant AND pa.modelo_id = v_mod;
    ELSIF v_origem = 'importado' THEN
      IF v_vt IS NOT NULL OR v_pv IS NULL THEN
        RAISE EXCEPTION 'armario_item_variante_invalida: item % - produto importado usa produto_variante_id', v_i USING ERRCODE = 'P0001';
      END IF;
      SELECT true, piv.cor_id, piv.cor_apelido_id INTO v_achou, v_cor, v_ap
        FROM public.produto_importado_variantes piv
        JOIN public.produtos_importados pi ON pi.id = piv.produto_importado_id AND pi.tenant_id = v_tenant
       WHERE piv.id = v_pv AND piv.tenant_id = v_tenant AND pi.modelo_id = v_mod;
    ELSE
      IF v_pv IS NOT NULL OR v_vt IS NULL THEN
        RAISE EXCEPTION 'armario_item_variante_invalida: item % - produto interno usa variante_tecido_id', v_i USING ERRCODE = 'P0001';
      END IF;
      -- interno: a variante tem que ser do Tecido 1 do BOM do modelo (regra da C1)
      SELECT true, vt.cor_id, vt.cor_apelido_id INTO v_achou, v_cor, v_ap
        FROM public.variantes_tecido vt
       WHERE vt.id = v_vt AND vt.tenant_id = v_tenant
         AND EXISTS (SELECT 1
                       FROM public.modelo_tecido_variantes mtv
                       JOIN public.modelo_tecidos mt ON mt.id = mtv.modelo_tecido_id
                      WHERE mtv.variante_tecido_id = vt.id AND mt.modelo_id = v_mod AND mt.tipo = 'tecido' AND mt.numero = 1);
    END IF;

    IF NOT coalesce(v_achou, false) OR v_cor IS NULL THEN
      -- "cor removida": item que ja esta NESTE armario com o mesmo ponteiro preserva o snapshot gravado; item novo = recusa
      v_cor := NULL; v_ap := NULL; v_achou := false;
      IF v_id IS NOT NULL THEN
        SELECT true, ai.cor_id, ai.cor_apelido_id INTO v_achou, v_cor, v_ap
          FROM public.armario_itens ai
         WHERE ai.armario_id = v_id AND ai.tenant_id = v_tenant AND ai.modelo_id = v_mod
           AND ai.variante_tecido_id IS NOT DISTINCT FROM v_vt AND ai.produto_variante_id IS NOT DISTINCT FROM v_pv
         LIMIT 1;
      END IF;
      IF NOT coalesce(v_achou, false) THEN
        RAISE EXCEPTION 'armario_item_variante_invalida: item % - variante inexistente, sem cor ou que nao pertence ao produto', v_i USING ERRCODE = 'P0001';
      END IF;
    END IF;

    v_rows := v_rows || jsonb_build_object(
      'modelo_id', v_mod, 'origem', coalesce(v_origem, 'interno'), 'variante_tecido_id', v_vt, 'produto_variante_id', v_pv,
      'cor_id', v_cor, 'cor_apelido_id', v_ap, 'ordem', v_i);
  END LOOP;

  -- [auditoria global] os itens do armario sao apagados e regravados: a foto de ANTES (armario novo = vazia) e, no fim, 1 registro com o que mudou
  IF v_id IS NOT NULL THEN
    v_antes := public._audit_secao_foto('armario', jsonb_build_object('id', v_id));
  END IF;

  -- cabecalho (ano/mes proprios; colecao_id/colecao/subcolecao ficam NULL - colunas legadas)
  IF v_id IS NULL THEN
    INSERT INTO public.armarios (tenant_id, ano_id, mes_id, nome, colunas, status, ordem)
    VALUES (v_tenant, _ano_id, _mes_id, v_nome, v_colunas, v_status,
            coalesce((SELECT max(a.ordem) FROM public.armarios a
                       WHERE a.tenant_id = v_tenant AND a.ano_id = _ano_id AND a.mes_id = _mes_id), 0) + 1)
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.armarios
       SET ano_id  = _ano_id,
           mes_id  = _mes_id,
           nome    = v_nome,
           colunas = v_colunas,
           status  = v_status
     WHERE id = v_id AND tenant_id = v_tenant;
    DELETE FROM public.armario_itens WHERE armario_id = v_id AND tenant_id = v_tenant;
  END IF;

  -- itens: estado completo, ordem = indice 1-based
  BEGIN
    INSERT INTO public.armario_itens (tenant_id, armario_id, modelo_id, origem, variante_tecido_id, produto_variante_id, cor_id, cor_apelido_id, ordem)
    SELECT v_tenant, v_id, r.modelo_id, r.origem, r.variante_tecido_id, r.produto_variante_id, r.cor_id, r.cor_apelido_id, r.ordem
      FROM jsonb_to_recordset(v_rows) AS r(modelo_id uuid, origem text, variante_tecido_id uuid, produto_variante_id uuid, cor_id uuid, cor_apelido_id uuid, ordem int)
     ORDER BY r.ordem;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'armario_item_duplicado: a mesma variante aparece mais de uma vez neste armario' USING ERRCODE = 'P0001';
  END;

  PERFORM public._audit_secao_registrar('armario', jsonb_build_object('id', v_id), v_antes);
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public._armario_duplicar_core(_id uuid, _novo_nome text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_nome   text := btrim(coalesce(_novo_nome, ''));
  v_src    record;
  v_id     uuid;
BEGIN
  IF v_tenant IS NULL OR v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'armario_sem_loja: usuario sem loja ativa' USING ERRCODE = '42501';
  END IF;
  IF v_nome = '' THEN
    RAISE EXCEPTION 'armario_nome_obrigatorio: informe o nome do novo armario' USING ERRCODE = 'P0001';
  END IF;
  -- origem: da loja (ANTI-CROSS-TENANT); FOR SHARE segura um salvar concorrente ate a copia terminar. Publicado PODE ser copiado.
  SELECT a.ano_id, a.mes_id, a.colunas INTO v_src
    FROM public.armarios a WHERE a.id = _id AND a.tenant_id = v_tenant FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'armario_nao_encontrado: armario inexistente ou de outra loja' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('armario_ordem|' || v_tenant::text || '|' || coalesce(v_src.ano_id::text, '') || '|' || coalesce(v_src.mes_id::text, ''), 0));

  INSERT INTO public.armarios (tenant_id, ano_id, mes_id, nome, colunas, status, ordem)
  VALUES (v_tenant, v_src.ano_id, v_src.mes_id, v_nome, v_src.colunas, 'rascunho',
          coalesce((SELECT max(a.ordem) FROM public.armarios a
                     WHERE a.tenant_id = v_tenant AND a.ano_id IS NOT DISTINCT FROM v_src.ano_id AND a.mes_id IS NOT DISTINCT FROM v_src.mes_id), 0) + 1)
  RETURNING id INTO v_id;

  -- itens: copia fiel (snapshot de cor/ponteiros/origem) na MESMA ordem
  INSERT INTO public.armario_itens (tenant_id, armario_id, modelo_id, origem, variante_tecido_id, produto_variante_id, cor_id, cor_apelido_id, ordem)
  SELECT v_tenant, v_id, i.modelo_id, i.origem, i.variante_tecido_id, i.produto_variante_id, i.cor_id, i.cor_apelido_id, i.ordem
    FROM public.armario_itens i
   WHERE i.armario_id = _id AND i.tenant_id = v_tenant
   ORDER BY i.ordem;

  -- [auditoria global] o armario copiado nasce com os itens: 1 registro (a copia ganha o criou do cabecalho pelo gatilho)
  PERFORM public._audit_secao_registrar('armario', jsonb_build_object('id', v_id), '{}'::jsonb);
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.otb_salvar_colecao(_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant   uuid    := public.get_user_tenant_id();
  v_id       uuid    := nullif(_payload->>'id','')::uuid;
  v_nome     text    := trim(coalesce(_payload->>'nome',''));
  v_subs     jsonb   := coalesce(_payload->'subs', '[]'::jsonb);
  v_has_subs boolean := jsonb_array_length(v_subs) > 0;
  v_kept     uuid[];
  v_sub      jsonb;
  v_sub_id   uuid;
  v_weeks    jsonb;
  v_cats     jsonb;
  v_meta     jsonb;
  v_i        int := 0;
  v_orfa     text;
  v_rev_base int := nullif(_payload->>'rev_base','')::int;
  v_rev      int;
  v_antes    jsonb;
begin
  if v_tenant is null then raise exception 'Sem tenant'; end if;
  if not public.tenant_module_enabled('otb') then
    raise exception 'Módulo otb não habilitado para esta loja' using errcode='42501';
  end if;
  PERFORM public._seg_exige_pagina('otb');  -- [backend B5 / P-258 A] gravar o OTB exige EDITAR a pagina OTB
  if v_nome = '' then raise exception 'Informe o nome da coleção.'; end if;

  -- Upsert da coleção.
  if v_id is null then
    insert into colecoes (nome, ano_id, mes_id, orcamento)
    values (v_nome, nullif(_payload->>'ano_id','')::uuid, nullif(_payload->>'mes_id','')::uuid,
            nullif(_payload->>'orcamento','')::numeric)
    returning id into v_id;  -- set_tenant_id_trg preenche tenant_id
  else
    -- trava otimista (Fase 3) — P0409 se outra pessoa salvou no meio. rev_base null = bypass.
    if v_rev_base is not null then
      select otb_rev into v_rev from colecoes where id = v_id and tenant_id = v_tenant for update;
      if v_rev is distinct from v_rev_base then
        raise exception 'conflito_versao: o registro foi salvo por outra pessoa' using errcode='P0409';
      end if;
    end if;
    update colecoes set
      nome = v_nome,
      ano_id = nullif(_payload->>'ano_id','')::uuid,
      mes_id = nullif(_payload->>'mes_id','')::uuid,
      orcamento = nullif(_payload->>'orcamento','')::numeric
    where id = v_id and tenant_id = v_tenant;
    if not found then raise exception 'Coleção não encontrada'; end if;
  end if;

  -- [auditoria global] as semanas e a distribuicao por categoria sao apagadas e regravadas: a foto de ANTES e, no fim, 1 registro com o que mudou (o cabecalho da colecao e as subcolecoes saem pelos gatilhos)
  v_antes := public._audit_secao_foto('otb_semanas', jsonb_build_object('id', v_id));

  -- Regrava do zero: apaga semanas + distribuição (todos os níveis) da coleção (derivado/barato).
  delete from colecao_semana_categorias where colecao_id = v_id;
  delete from colecao_semanas where colecao_id = v_id;

  if v_has_subs then
    -- Subcoleções que continuam (as que trazem id). As demais serão removidas.
    select coalesce(array_agg(nullif(s->>'id','')::uuid) filter (where nullif(s->>'id','') is not null), '{}'::uuid[])
      into v_kept from jsonb_array_elements(v_subs) s;

    -- Antes de remover: bloqueia se alguma removida tem Planejamento de Tecido vinculado.
    select cs.nome into v_orfa
      from colecao_subcolecoes cs
      join plan_tecido_subcolecoes pts on pts.subcolecao_id = cs.id
     where cs.colecao_id = v_id and not (cs.id = any(v_kept))
     order by cs.ordem limit 1;
    if v_orfa is not null then
      raise exception 'A subcoleção "%" tem Planejamento de Tecido vinculado — remova o planejamento dela antes de excluí-la.', v_orfa using errcode='P0001';
    end if;
    delete from colecao_subcolecoes where colecao_id = v_id and not (id = any(v_kept));

    -- Insere/atualiza cada subcoleção (na ordem) + regrava suas semanas e distribuição.
    for v_sub in select value from jsonb_array_elements(v_subs) loop
      v_sub_id := nullif(v_sub->>'id','')::uuid;
      if v_sub_id is null then
        insert into colecao_subcolecoes (colecao_id, nome, ordem)
        values (v_id, v_sub->>'nome', v_i) returning id into v_sub_id;
      else
        update colecao_subcolecoes set nome = v_sub->>'nome', ordem = v_i
        where id = v_sub_id and colecao_id = v_id;
      end if;
      v_weeks := coalesce(v_sub->'weeks', '{}'::jsonb);
      v_cats  := coalesce(v_sub->'cats',  '{}'::jsonb);
      v_meta  := coalesce(v_sub->'meta',  '{}'::jsonb);
      insert into colecao_semanas (colecao_id, subcolecao_id, semana, qtd_planejada, texto, data)
        select v_id, v_sub_id, k, coalesce((v_weeks->>k)::int, 0),
               nullif(v_meta->k->>'texto',''), nullif(v_meta->k->>'data','')::date
        from jsonb_object_keys(v_weeks) k;
      insert into colecao_semana_categorias (colecao_id, subcolecao_id, semana, categoria_id, qtd)
        select v_id, v_sub_id, wk.key, cat.key::uuid, cat.value::int
        from jsonb_each(v_cats) wk, jsonb_each_text(wk.value) cat
        where (v_weeks ? wk.key) and cat.value::int > 0;
      v_i := v_i + 1;
    end loop;
  else
    -- Sem subcoleções: remove todas — mas bloqueia se alguma tem Planejamento de Tecido.
    select cs.nome into v_orfa
      from colecao_subcolecoes cs
      join plan_tecido_subcolecoes pts on pts.subcolecao_id = cs.id
     where cs.colecao_id = v_id
     order by cs.ordem limit 1;
    if v_orfa is not null then
      raise exception 'A subcoleção "%" tem Planejamento de Tecido vinculado — remova o planejamento dela antes de excluí-la.', v_orfa using errcode='P0001';
    end if;
    delete from colecao_subcolecoes where colecao_id = v_id;
    v_weeks := coalesce(_payload->'weeks',    '{}'::jsonb);
    v_cats  := coalesce(_payload->'weekCats', '{}'::jsonb);
    v_meta  := coalesce(_payload->'weeksMeta','{}'::jsonb);
    insert into colecao_semanas (colecao_id, subcolecao_id, semana, qtd_planejada, texto, data)
      select v_id, null, k, coalesce((v_weeks->>k)::int, 0),
             nullif(v_meta->k->>'texto',''), nullif(v_meta->k->>'data','')::date
      from jsonb_object_keys(v_weeks) k;
    insert into colecao_semana_categorias (colecao_id, subcolecao_id, semana, categoria_id, qtd)
      select v_id, null, wk.key, cat.key::uuid, cat.value::int
      from jsonb_each(v_cats) wk, jsonb_each_text(wk.value) cat
      where (v_weeks ? wk.key) and cat.value::int > 0;
  end if;

  -- Atribuições de cards feitas NO EDITOR (não-classificados), aplicadas junto no Save.
  if jsonb_array_length(coalesce(_payload->'assignments','[]'::jsonb)) > 0 then
    perform set_config('app.otb_reconciling', 'on', true);
    for v_sub in select value from jsonb_array_elements(_payload->'assignments') loop
      if nullif(v_sub->>'sub_nome','') is not null
         and not exists (select 1 from public.colecao_subcolecoes where colecao_id = v_id and nome = v_sub->>'sub_nome') then
        raise exception 'Subcoleção "%" não encontrada para atribuição', v_sub->>'sub_nome';
      end if;
      update public.modelos set subcolecao = nullif(v_sub->>'sub_nome',''), semana = v_sub->>'semana'
      where id = (v_sub->>'modelo_id')::uuid and colecao_id = v_id and tenant_id = v_tenant;
    end loop;
    perform set_config('app.otb_reconciling', 'off', true);
  end if;

  perform public._audit_secao_registrar('otb_semanas', jsonb_build_object('id', v_id), v_antes);
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.set_artigo_categorias(_artigo_id uuid, _pares jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tenant uuid := public.get_user_tenant_id(); v_antes jsonb;
begin
  if v_tenant is null then raise exception 'Sem tenant'; end if;
  if not exists (select 1 from artigos where id = _artigo_id and tenant_id = v_tenant) then
    raise exception 'Tecido não encontrado';
  end if;
  -- [auditoria global] as categorias do tecido sao apagadas e regravadas: a foto de ANTES e, no fim, 1 registro com o que mudou
  v_antes := public._audit_secao_foto('artigo_cat', jsonb_build_object('id', _artigo_id));
  delete from artigo_categorias_tecido where artigo_id = _artigo_id;
  if _pares is not null and jsonb_typeof(_pares) = 'array' and jsonb_array_length(_pares) > 0 then
    insert into artigo_categorias_tecido (artigo_id, categoria_tecido_id, subcategoria_tecido_id)
    -- [seg s3c] (Reforco de seguranca S3c, B3) so categoria da MESMA loja do tecido; a de outra loja (ou inexistente) e ignorada.
    -- DISTINCT ON: categoria repetida em _pares vira UM par (a 1a ocorrencia vale) - como o any(uuid[]) de antes, nao estoura a UNIQUE (artigo_id, categoria_tecido_id).
    select distinct on (ct.id) _artigo_id, ct.id, nullif(p.elem->>'subcategoria_tecido_id', '')::uuid
      from jsonb_array_elements(_pares) with ordinality as p(elem, ord)
      join public.categorias_tecido ct
        on ct.id = nullif(p.elem->>'categoria_tecido_id', '')::uuid and ct.tenant_id = v_tenant
     order by ct.id, p.ord;
  end if;
  perform public._audit_secao_registrar('artigo_cat', jsonb_build_object('id', _artigo_id), v_antes);
end $function$;

CREATE OR REPLACE FUNCTION public.set_empresa_categorias(_empresa jsonb, _cats uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid := public.get_user_tenant_id();
  v_id     uuid := nullif(_empresa->>'id','')::uuid;
  v_tipo   text := _empresa->>'tipo';
  v_nome   text := trim(coalesce(_empresa->>'nome_fantasia',''));
  v_antes  jsonb;
begin
  if v_tenant is null then raise exception 'Sem tenant'; end if;
  if v_tipo not in ('material','servico') then raise exception 'Tipo de empresa inválido.'; end if;
  if v_nome = '' then raise exception 'Informe o nome fantasia.'; end if;
  if array_length(_cats,1) is null then raise exception 'Selecione ao menos uma categoria.'; end if;

  -- Categorias têm que ser do tenant (ou globais). Barra id de outra loja.
  if v_tipo = 'servico' then
    if exists (select 1 from unnest(_cats) c
               where not exists (select 1 from categorias_terceirizado t
                                 where t.id = c and (t.tenant_id = v_tenant or t.tenant_id is null))) then
      raise exception 'Categoria de serviço inválida para esta loja.';
    end if;
  else
    if exists (select 1 from unnest(_cats) c
               where not exists (select 1 from categorias_fornecedor f
                                 where f.id = c and (f.tenant_id = v_tenant or f.tenant_id is null))) then
      raise exception 'Categoria do fornecedor inválida para esta loja.';
    end if;
  end if;

  if v_id is null then
    insert into empresas (
      tipo, nome_fantasia, cnpj, razao_social, situacao_cadastral,
      telefone, email, logradouro, cep, municipio, uf, contato, observacoes, prazo_pagamento
    ) values (
      v_tipo, v_nome,
      nullif(_empresa->>'cnpj',''), nullif(_empresa->>'razao_social',''),
      nullif(_empresa->>'situacao_cadastral',''), nullif(_empresa->>'telefone',''),
      nullif(_empresa->>'email',''), nullif(_empresa->>'logradouro',''),
      nullif(_empresa->>'cep',''), nullif(_empresa->>'municipio',''),
      nullif(_empresa->>'uf',''), nullif(_empresa->>'contato',''),
      nullif(_empresa->>'observacoes',''), nullif(_empresa->>'prazo_pagamento','')
    ) returning id into v_id;  -- set_tenant_id_trg preenche tenant_id
  else
    update empresas set
      tipo = v_tipo,
      nome_fantasia = v_nome,
      cnpj = nullif(_empresa->>'cnpj',''),
      razao_social = nullif(_empresa->>'razao_social',''),
      situacao_cadastral = nullif(_empresa->>'situacao_cadastral',''),
      telefone = nullif(_empresa->>'telefone',''),
      email = nullif(_empresa->>'email',''),
      logradouro = nullif(_empresa->>'logradouro',''),
      cep = nullif(_empresa->>'cep',''),
      municipio = nullif(_empresa->>'municipio',''),
      uf = nullif(_empresa->>'uf',''),
      contato = nullif(_empresa->>'contato',''),
      observacoes = nullif(_empresa->>'observacoes',''),
      prazo_pagamento = nullif(_empresa->>'prazo_pagamento','')
    where id = v_id and tenant_id = v_tenant;
    if not found then raise exception 'Empresa não encontrada'; end if;
  end if;

  -- [auditoria global] as categorias da empresa sao apagadas e regravadas: a foto de ANTES (empresa nova = vazia) e, no fim, 1 registro com o que mudou
  v_antes := public._audit_secao_foto('empresa_cat', jsonb_build_object('id', v_id));

  -- Sincroniza junctions (limpa também a do OUTRO tipo, caso o tipo tenha mudado).
  delete from empresa_categorias_fornecedor where empresa_id = v_id and tenant_id = v_tenant;
  delete from empresa_categorias_servico     where empresa_id = v_id and tenant_id = v_tenant;
  if v_tipo = 'servico' then
    insert into empresa_categorias_servico (empresa_id, categoria_terceirizado_id)
    select v_id, unnest(_cats);
  else
    insert into empresa_categorias_fornecedor (empresa_id, categoria_fornecedor_id)
    select v_id, unnest(_cats);
  end if;

  perform public._audit_secao_registrar('empresa_cat', jsonb_build_object('id', v_id), v_antes);
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public._salvar_oc_tecido_core(_oc_id uuid, _oc jsonb, _itens jsonb, _rev_base integer DEFAULT NULL::integer, _cq_rolos jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_oc_id uuid := _oc_id;
  v_status text := COALESCE(_oc->>'status', 'encomendado');
  v_recebido boolean := (_oc->>'status' = 'recebido');
  v_keep uuid[];
  v_num text;
  r jsonb;
  v_aud_itens jsonb := '{}'::jsonb;  -- [auditoria global] foto dos itens de ANTES do Salvar (so a auditoria usa)
  v_sil text;  -- [auditoria global] chave de silencio de antes (so o tecido: o gatilho dos itens, 630000)
BEGIN
  -- trava otimista (spec 2026-08-03)
  if _rev_base is not null then
    declare v_rev int;
    begin
      select rev into v_rev from public.ocs_tecido
        where id = _oc_id and (tenant_id = public.get_user_tenant_id() or public.is_super_admin())
        for update;
      if v_rev is distinct from _rev_base then
        raise exception 'conflito_versao: o registro foi salvo por outra pessoa'
          using errcode = 'P0409';
      end if;
    end;
  end if;

  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant';
  END IF;
  -- [auditoria global] a foto dos itens ANTES de gravar qualquer coisa (OC nova = foto vazia); depois do Salvar a _audit_oc_itens_registrar compara e grava 1 registro so se algum item mudou
  v_aud_itens := public._audit_oc_itens_foto('tecido', _oc_id);
  -- [auditoria global, rodada 2] os itens PROPRIOS desta OC ja saem no registro de secao (no fim): o gatilho dos itens (630000) fica calado so daqui ate o bloco do CQ dos rolos, que mexe em itens
  -- de OUTRAS OCs (os rolos) e tem de deixar o proprio registro. A chave volta ao valor de antes (set_config local).
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN 'ocs_tecido_itens' ELSE v_sil || ',ocs_tecido_itens' END, true);

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    JOIN public.artigos a ON a.id = (e->>'artigo_id')::uuid
    WHERE e->>'artigo_id' IS NOT NULL AND a.tenant_id IS DISTINCT FROM v_tenant
  ) THEN
    RAISE EXCEPTION 'Tecido de outra loja não pode ser adicionado à OC.';
  END IF;

  -- [entrada oc tecido] a colecao do OTB escolhida na Entrada tem de ser DESTA loja (a tela so manda o id que veio das sugestoes da propria loja). Chave ausente ou vazia = nada a
  -- validar. Recusa ANTES de gravar qualquer coisa (linha, itens, parcelas e rev ficam como estavam). Mensagem so ASCII.
  IF nullif(_oc->>'entrada_colecao_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.colecoes c WHERE c.id = nullif(_oc->>'entrada_colecao_id', '')::uuid AND c.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'entrada_colecao_invalida: colecao de outra loja ou inexistente' USING ERRCODE = 'P0001';
  END IF;

  IF v_oc_id IS NULL THEN
    v_num := _oc->>'numero_pedido';
    IF v_num IS NOT NULL AND v_num <> '' THEN
      WHILE EXISTS (SELECT 1 FROM public.ocs_tecido WHERE tenant_id = v_tenant AND numero_pedido = v_num) LOOP
        v_num := regexp_replace(v_num, '\d+$', lpad(((regexp_replace(v_num,'^.*\D',''))::bigint + 1)::text, 5, '0'));
      END LOOP;
    END IF;

    INSERT INTO public.ocs_tecido
      (tenant_id, numero_pedido, responsavel_id, responsavel_nome, empresa_id, representante_id,
       data_pedido, data_prevista_entrega, data_entrega, prazo_pagamento, quantidade_prazos,
       observacoes_entrega, observacoes_defeitos, anexo_pedido_url, modelo_sugerido_url, nf_url,
       parcelas_recebimento, valor_previsto_total, valor_real_total, status, data_nota_entrada,
       entrada, entrada_colecao_id, entrada_colecao, entrada_subcolecao, entrada_mes, entrada_ano)
    VALUES
      (v_tenant, v_num, (_oc->>'responsavel_id')::uuid, _oc->>'responsavel_nome',
       (_oc->>'empresa_id')::uuid, (_oc->>'representante_id')::uuid,
       (_oc->>'data_pedido')::date, (_oc->>'data_prevista_entrega')::date, (_oc->>'data_entrega')::date,
       _oc->>'prazo_pagamento', COALESCE((_oc->>'quantidade_prazos')::int, 1),
       _oc->>'observacoes_entrega', _oc->>'observacoes_defeitos', _oc->>'anexo_pedido_url',
       _oc->>'modelo_sugerido_url', _oc->>'nf_url', COALESCE(_oc->'parcelas_recebimento', '[]'::jsonb),
       COALESCE((_oc->>'valor_previsto_total')::numeric, 0), COALESCE((_oc->>'valor_real_total')::numeric, 0),
       'encomendado', NULLIF(_oc->>'data_nota_entrada', '')::date,
       nullif(btrim(_oc->>'entrada'), ''), nullif(_oc->>'entrada_colecao_id', '')::uuid, nullif(btrim(_oc->>'entrada_colecao'), ''),
       nullif(btrim(_oc->>'entrada_subcolecao'), ''), nullif(_oc->>'entrada_mes', '')::smallint, nullif(btrim(_oc->>'entrada_ano'), ''))
    RETURNING id INTO v_oc_id;

    INSERT INTO public.ocs_tecido_itens
      (oc_tecido_id, artigo_id, artigo_numero, variante_tecido_id, quantidade_pedida,
       quantidade_recebida, rendimento, cancelado, rolos_planejados, preco,
       cq_ok, cq_alerta_status, cq_observacao)
    SELECT v_oc_id, (e->>'artigo_id')::uuid, (e->>'artigo_numero')::int, (e->>'variante_tecido_id')::uuid,
           (e->>'quantidade_pedida')::numeric, (e->>'quantidade_recebida')::numeric,
           (e->>'rendimento')::numeric, COALESCE((e->>'cancelado')::boolean, false), e->'rolos_planejados',
           NULLIF(e->>'preco','')::numeric,
           -- [cq no salvar] chave ausente = default da coluna (item novo)
           COALESCE((e->>'cq_ok')::boolean, false),
           (CASE WHEN e ? 'cq_alerta' AND COALESCE((e->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status,
           NULLIF(e->>'cq_observacao','')
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    WHERE e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL;

    IF v_recebido THEN
      UPDATE public.ocs_tecido SET status = 'recebido' WHERE id = v_oc_id;
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.ocs_tecido
                   WHERE id = v_oc_id AND (tenant_id = v_tenant OR public.is_super_admin())) THEN
      RAISE EXCEPTION 'OC não encontrada ou sem permissão';
    END IF;
    -- [seg s6] (Reforco de seguranca S6, P-236 = D7 A) o Salvar NUNCA faz uma OC recebida voltar: so o "Desmarcar recebimento"
    -- (desmarcar_recebimento_oc*) desfaz o recebimento. Trava a linha (2 abas: B recebeu enquanto A editava -> A e recusado).
    IF (SELECT o.status FROM public.ocs_tecido o WHERE o.id = v_oc_id FOR UPDATE) = 'recebido'
       AND v_status IS DISTINCT FROM 'recebido' THEN
      RAISE EXCEPTION 'oc_recebida_so_desmarcar: OC recebida so volta a encomendada pelo Desmarcar recebimento' USING ERRCODE = 'P0001';
    END IF;

    v_keep := ARRAY(SELECT (e->>'id')::uuid FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
                    WHERE e->>'id' IS NOT NULL AND e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL);
    DELETE FROM public.ocs_tecido_itens WHERE oc_tecido_id = v_oc_id AND NOT (id = ANY(v_keep));

    FOR r IN SELECT e FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
             WHERE e->>'id' IS NOT NULL AND e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL
    LOOP
      UPDATE public.ocs_tecido_itens SET
        artigo_id = (r->>'artigo_id')::uuid,
        artigo_numero = (r->>'artigo_numero')::int,
        variante_tecido_id = (r->>'variante_tecido_id')::uuid,
        quantidade_pedida = (r->>'quantidade_pedida')::numeric,
        quantidade_recebida = (r->>'quantidade_recebida')::numeric,
        rendimento = (r->>'rendimento')::numeric,
        cancelado = COALESCE((r->>'cancelado')::boolean, false),
        rolos_planejados = r->'rolos_planejados',
        preco = NULLIF(r->>'preco','')::numeric,
        -- [cq no salvar] chave presente = grava; chave ausente = mantem (preserva a resolucao feita nos Alertas)
        cq_ok = CASE WHEN r ? 'cq_ok' THEN COALESCE((r->>'cq_ok')::boolean, cq_ok) ELSE cq_ok END,
        cq_alerta_status = CASE WHEN r ? 'cq_alerta'
          THEN (CASE WHEN COALESCE((r->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status
          ELSE cq_alerta_status END,
        cq_observacao = CASE WHEN r ? 'cq_observacao' THEN NULLIF(r->>'cq_observacao','') ELSE cq_observacao END
      WHERE id = (r->>'id')::uuid AND oc_tecido_id = v_oc_id;
    END LOOP;

    INSERT INTO public.ocs_tecido_itens
      (oc_tecido_id, artigo_id, artigo_numero, variante_tecido_id, quantidade_pedida,
       quantidade_recebida, rendimento, cancelado, rolos_planejados, preco,
       cq_ok, cq_alerta_status, cq_observacao)
    SELECT v_oc_id, (e->>'artigo_id')::uuid, (e->>'artigo_numero')::int, (e->>'variante_tecido_id')::uuid,
           (e->>'quantidade_pedida')::numeric, (e->>'quantidade_recebida')::numeric,
           (e->>'rendimento')::numeric, COALESCE((e->>'cancelado')::boolean, false), e->'rolos_planejados',
           NULLIF(e->>'preco','')::numeric,
           -- [cq no salvar] chave ausente = default da coluna (item novo)
           COALESCE((e->>'cq_ok')::boolean, false),
           (CASE WHEN e ? 'cq_alerta' AND COALESCE((e->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status,
           NULLIF(e->>'cq_observacao','')
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    WHERE e->>'id' IS NULL AND e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL;

    UPDATE public.ocs_tecido SET
      numero_pedido = _oc->>'numero_pedido',
      responsavel_id = (_oc->>'responsavel_id')::uuid,
      responsavel_nome = _oc->>'responsavel_nome',
      empresa_id = (_oc->>'empresa_id')::uuid,
      representante_id = (_oc->>'representante_id')::uuid,
      data_pedido = (_oc->>'data_pedido')::date,
      data_prevista_entrega = (_oc->>'data_prevista_entrega')::date,
      data_entrega = (_oc->>'data_entrega')::date,
      prazo_pagamento = _oc->>'prazo_pagamento',
      quantidade_prazos = COALESCE((_oc->>'quantidade_prazos')::int, 1),
      observacoes_entrega = _oc->>'observacoes_entrega',
      observacoes_defeitos = _oc->>'observacoes_defeitos',
      anexo_pedido_url = _oc->>'anexo_pedido_url',
      modelo_sugerido_url = _oc->>'modelo_sugerido_url',
      nf_url = _oc->>'nf_url',
      parcelas_recebimento = COALESCE(_oc->'parcelas_recebimento', '[]'::jsonb),
      valor_previsto_total = COALESCE((_oc->>'valor_previsto_total')::numeric, 0),
      valor_real_total = COALESCE((_oc->>'valor_real_total')::numeric, 0),
      data_nota_entrada = CASE WHEN _oc ? 'data_nota_entrada' THEN NULLIF(_oc->>'data_nota_entrada', '')::date ELSE data_nota_entrada END,  -- chave ausente (front antigo) = mantém
      entrada = CASE WHEN _oc ? 'entrada' THEN nullif(btrim(_oc->>'entrada'), '') ELSE entrada END,  -- [entrada oc tecido] chave ausente (aba velha, CQ de Tecido, OC do Plan. Tecido) = mantem; presente (null limpa) = grava
      entrada_colecao_id = CASE WHEN _oc ? 'entrada_colecao_id' THEN nullif(_oc->>'entrada_colecao_id', '')::uuid ELSE entrada_colecao_id END,
      entrada_colecao = CASE WHEN _oc ? 'entrada_colecao' THEN nullif(btrim(_oc->>'entrada_colecao'), '') ELSE entrada_colecao END,
      entrada_subcolecao = CASE WHEN _oc ? 'entrada_subcolecao' THEN nullif(btrim(_oc->>'entrada_subcolecao'), '') ELSE entrada_subcolecao END,
      entrada_mes = CASE WHEN _oc ? 'entrada_mes' THEN nullif(_oc->>'entrada_mes', '')::smallint ELSE entrada_mes END,
      entrada_ano = CASE WHEN _oc ? 'entrada_ano' THEN nullif(btrim(_oc->>'entrada_ano'), '') ELSE entrada_ano END,
      status = v_status
    WHERE id = v_oc_id;
  END IF;

  -- A OC dita o preço, mas o cadastro reflete o preço da OC MAIS RECENTE por variante (por
  -- data_pedido, depois created_at). Editar uma OC antiga NÃO muda o cadastro se há OC mais recente.
  UPDATE public.variantes_tecido vt SET preco = latest.preco
  FROM (
    SELECT DISTINCT ON (oti.variante_tecido_id) oti.variante_tecido_id, oti.preco
    FROM public.ocs_tecido_itens oti
    JOIN public.ocs_tecido oc ON oc.id = oti.oc_tecido_id
    WHERE oc.tenant_id = v_tenant
      AND oti.preco IS NOT NULL
      AND COALESCE(oti.cancelado, false) = false
      AND oti.variante_tecido_id IN (
        SELECT (e->>'variante_tecido_id')::uuid FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
        WHERE e->>'variante_tecido_id' IS NOT NULL
      )
    ORDER BY oti.variante_tecido_id, oc.data_pedido DESC NULLS LAST, oc.created_at DESC
  ) latest
  WHERE vt.id = latest.variante_tecido_id AND vt.tenant_id = v_tenant AND vt.preco IS DISTINCT FROM latest.preco;

  -- [auditoria global, rodada 2] fim do trecho calado: o CQ dos rolos abaixo grava 1 registro de item por rolo que mudou (loja do rolo, autor de quem salvou)
  PERFORM set_config('app.audit_silencio', v_sil, true);

  -- [cq no salvar] CQ dos itens de ROLO existentes desta OC (modo rolo): chave presente = grava, ausente = mantem.
  -- Restrito a item de um rolo cuja origem e item DESTA OC e da mesma loja; id de outra OC/loja nao casa (silencioso). Nao mexe em parcelas.
  IF _cq_rolos IS NOT NULL AND jsonb_typeof(_cq_rolos) = 'array' THEN
    FOR r IN SELECT e FROM jsonb_array_elements(_cq_rolos) e WHERE e->>'item_id' IS NOT NULL LOOP
      UPDATE public.ocs_tecido_itens oti SET
        cq_ok = CASE WHEN r ? 'cq_ok' THEN COALESCE((r->>'cq_ok')::boolean, oti.cq_ok) ELSE oti.cq_ok END,
        cq_alerta_status = CASE WHEN r ? 'cq_alerta'
          THEN (CASE WHEN COALESCE((r->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status
          ELSE oti.cq_alerta_status END,
        cq_observacao = CASE WHEN r ? 'cq_observacao' THEN NULLIF(r->>'cq_observacao','') ELSE oti.cq_observacao END
      WHERE oti.id = (r->>'item_id')::uuid
        AND EXISTS (
          SELECT 1 FROM public.ocs_tecido rolo
          JOIN public.ocs_tecido_itens orig ON orig.id = rolo.rolo_origem_item_id
          WHERE rolo.id = oti.oc_tecido_id
            AND rolo.is_rolo = true
            AND rolo.tenant_id = v_tenant
            AND orig.oc_tecido_id = v_oc_id
        );
    END LOOP;
  END IF;

  IF v_recebido THEN
    PERFORM public._recalcular_parcelas_core(v_oc_id, 'tecido');
  END IF;

  -- [auditoria global] 1 registro `editou` por Salvar, so se algum item foi acrescentado, tirado ou mudado (nao critico: se falhar, o Salvar da OC segue)
  PERFORM public._audit_oc_itens_registrar('tecido', v_oc_id, v_aud_itens);
  RETURN v_oc_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public._salvar_oc_aviamento_core(_oc_id uuid, _oc jsonb, _itens jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_oc_id uuid := _oc_id;
  v_status text := COALESCE(_oc->>'status', 'encomendado');
  v_recebido boolean := (_oc->>'status' = 'recebido');
  v_keep uuid[];
  v_num text;
  v_sem_cor text;
  r jsonb;
  v_aud_itens jsonb := '{}'::jsonb;  -- [auditoria global] foto dos itens de ANTES do Salvar (so a auditoria usa)
BEGIN
  -- trava otimista (spec 2026-08-03) — P0409 se outra pessoa salvou no meio. _rev_base null = bypass.
  IF _rev_base IS NOT NULL THEN
    DECLARE v_rev int;
    BEGIN
      SELECT rev INTO v_rev FROM public.ocs_aviamento
        WHERE id = _oc_id AND (tenant_id = public.get_user_tenant_id() OR public.is_super_admin())
        FOR UPDATE;
      IF v_rev IS DISTINCT FROM _rev_base THEN
        RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa'
          USING ERRCODE = 'P0409';
      END IF;
    END;
  END IF;

  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant';
  END IF;
  -- [auditoria global] a foto dos itens ANTES de gravar qualquer coisa (OC nova = foto vazia); depois do Salvar a _audit_oc_itens_registrar compara e grava 1 registro so se algum item mudou
  v_aud_itens := public._audit_oc_itens_foto('aviamento', _oc_id);

  -- A3: itens não podem referenciar aviamento de outra loja (nem de outro fornecedor que
  -- não o da OC). Fecha item órfão/IDOR via payload forjado. (empresa_id da OC é validada
  -- pelo trigger enforce_empresa_tenant.)
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    JOIN public.aviamentos a ON a.id = (e->>'aviamento_id')::uuid
    WHERE e->>'aviamento_id' IS NOT NULL
      AND ( a.tenant_id IS DISTINCT FROM v_tenant
            OR ( (_oc->>'empresa_id') IS NOT NULL AND a.empresa_id IS NOT NULL
                 AND a.empresa_id IS DISTINCT FROM (_oc->>'empresa_id')::uuid ) )
  ) THEN
    RAISE EXCEPTION 'Aviamento de outra loja ou fornecedor não pode ser adicionado à OC.';
  END IF;

  -- Variante (se informada) tem de pertencer ao aviamento do MESMO item e à loja
  -- (espelha o vínculo cor-apelido de salvar_variantes_aviamento). LEFT JOIN p/ que
  -- id inexistente/forjado (va.id IS NULL) também caia no RAISE.
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    LEFT JOIN public.variantes_aviamento va ON va.id = (e->>'variante_aviamento_id')::uuid
    WHERE NULLIF(e->>'variante_aviamento_id','') IS NOT NULL
      AND ( va.id IS NULL
            OR va.aviamento_id IS DISTINCT FROM (e->>'aviamento_id')::uuid
            OR va.tenant_id IS DISTINCT FROM v_tenant )
  ) THEN
    RAISE EXCEPTION 'Variante não pertence ao aviamento informado (ou é de outra loja).';
  END IF;

  -- [leves L9 fin #8, P-206 A] preco da COMPRA no item: numero >= 0. Vazio/ausente = preco do cadastro (gravado abaixo).
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    WHERE e->>'aviamento_id' IS NOT NULL
      AND NULLIF(e->>'preco','') IS NOT NULL
      AND (e->>'preco')::numeric < 0
  ) THEN
    RAISE EXCEPTION 'oc_aviamento_preco_invalido: o preco do item nao pode ser negativo' USING ERRCODE = 'P0001';
  END IF;

  -- [leves L9 est #5, P-208 A] aviamento com 2+ cores (variantes) exige a cor no item. Vale para item NOVO e para item
  -- EDITADO neste save (aviamento, cor, quantidades, cancelado ou preco efetivo diferentes do gravado); item antigo sem cor
  -- e NAO mexido (legado, ex.: FRANJA 00003118 da Ave Rara) so ganha aviso na tela e nao trava o save do resto da OC.
  -- Item cancelado nao exige (nao entra no estoque). Mesma regra no front (src/lib/oc-aviamento-item.ts). Aqui o item nao
  -- tem cor no payload; se o gravado tinha cor, ja conta como editado - por isso o preco efetivo dos 2 lados e o geral.
  SELECT regexp_replace(COALESCE(a.codigo_nome, a.codigo, '?'), '[^ -~]', '?', 'g') INTO v_sem_cor
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) WITH ORDINALITY AS e(j, n)
    JOIN public.aviamentos a ON a.id = (e.j->>'aviamento_id')::uuid
    LEFT JOIN public.ocs_aviamento_itens s
      ON v_oc_id IS NOT NULL AND s.id = NULLIF(e.j->>'id','')::uuid AND s.oc_aviamento_id = v_oc_id
   WHERE NULLIF(e.j->>'variante_aviamento_id','') IS NULL
     AND NOT COALESCE((e.j->>'cancelado')::boolean, false)
     AND (SELECT count(*) FROM public.variantes_aviamento va WHERE va.aviamento_id = a.id) >= 2
     AND ( s.id IS NULL
           OR s.aviamento_id IS DISTINCT FROM a.id
           OR s.variante_aviamento_id IS NOT NULL
           OR COALESCE(s.cancelado, false)
           OR s.quantidade_pedida IS DISTINCT FROM (e.j->>'quantidade_pedida')::numeric
           OR s.quantidade_recebida IS DISTINCT FROM (e.j->>'quantidade_recebida')::numeric
           OR ( e.j ? 'preco'
                AND COALESCE(NULLIF(e.j->>'preco','')::numeric, a.preco) IS DISTINCT FROM COALESCE(s.preco, a.preco) ) )
   ORDER BY e.n
   LIMIT 1;
  IF v_sem_cor IS NOT NULL THEN
    RAISE EXCEPTION 'oc_aviamento_cor_obrigatoria: %', v_sem_cor USING ERRCODE = 'P0001';
  END IF;

  IF v_oc_id IS NULL THEN
    -- INSERT: cria como 'encomendado' (trigger não gera parcela), itens, depois status final.
    v_num := _oc->>'numero_pedido';
    IF v_num IS NOT NULL AND v_num <> '' THEN
      WHILE EXISTS (SELECT 1 FROM public.ocs_aviamento WHERE tenant_id = v_tenant AND numero_pedido = v_num) LOOP
        v_num := regexp_replace(v_num, '\d+$', lpad(((regexp_replace(v_num,'^.*\D',''))::bigint + 1)::text, 5, '0'));
      END LOOP;
    END IF;

    INSERT INTO public.ocs_aviamento
      (tenant_id, numero_pedido, responsavel_nome, empresa_id, representante_id, data_pedido, data_prevista_entrega,
       data_entrega, prazo_pagamento, quantidade_prazos, nf_url, parcelas_recebimento, status, data_nota_entrada)
    VALUES
      (v_tenant, v_num, _oc->>'responsavel_nome', (_oc->>'empresa_id')::uuid, (_oc->>'representante_id')::uuid,
       (_oc->>'data_pedido')::date, (_oc->>'data_prevista_entrega')::date, (_oc->>'data_entrega')::date,
       _oc->>'prazo_pagamento', COALESCE((_oc->>'quantidade_prazos')::int, 1), _oc->>'nf_url',
       COALESCE(_oc->'parcelas_recebimento', '[]'::jsonb), 'encomendado', NULLIF(_oc->>'data_nota_entrada', '')::date)
    RETURNING id INTO v_oc_id;

    -- [leves L9] preco: o da compra (payload) ou, vazio/ausente, o do cadastro de hoje (congelado no item): o da COR
    -- (variantes_aviamento.preco > 0) senao o geral do aviamento (P-216 A).
    INSERT INTO public.ocs_aviamento_itens
      (oc_aviamento_id, aviamento_id, variante_aviamento_id, quantidade_pedida, quantidade_recebida, cancelado, preco)
    SELECT v_oc_id, (e->>'aviamento_id')::uuid, NULLIF(e->>'variante_aviamento_id','')::uuid,
           (e->>'quantidade_pedida')::numeric,
           (e->>'quantidade_recebida')::numeric, COALESCE((e->>'cancelado')::boolean, false),
           COALESCE(NULLIF(e->>'preco','')::numeric,
                    (SELECT COALESCE(CASE WHEN va.preco > 0 THEN va.preco END, a.preco)
                       FROM public.aviamentos a
                       LEFT JOIN public.variantes_aviamento va
                         ON va.id = NULLIF(e->>'variante_aviamento_id','')::uuid AND va.aviamento_id = a.id
                      WHERE a.id = (e->>'aviamento_id')::uuid))
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    WHERE e->>'aviamento_id' IS NOT NULL;

    IF v_recebido THEN
      UPDATE public.ocs_aviamento SET status = 'recebido' WHERE id = v_oc_id;
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.ocs_aviamento
                   WHERE id = v_oc_id AND (tenant_id = v_tenant OR public.is_super_admin())) THEN
      RAISE EXCEPTION 'OC não encontrada ou sem permissão';
    END IF;
    -- [seg s6] (Reforco de seguranca S6, P-236 = D7 A) o Salvar NUNCA faz uma OC recebida voltar: so o "Desmarcar recebimento"
    -- (desmarcar_recebimento_oc*) desfaz o recebimento. Trava a linha (2 abas: B recebeu enquanto A editava -> A e recusado).
    IF (SELECT o.status FROM public.ocs_aviamento o WHERE o.id = v_oc_id FOR UPDATE) = 'recebido'
       AND v_status IS DISTINCT FROM 'recebido' THEN
      RAISE EXCEPTION 'oc_recebida_so_desmarcar: OC recebida so volta a encomendada pelo Desmarcar recebimento' USING ERRCODE = 'P0001';
    END IF;

    -- diff de itens por id (preserva ids). keep = ids enviados.
    v_keep := ARRAY(SELECT (e->>'id')::uuid FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
                    WHERE e->>'id' IS NOT NULL AND e->>'aviamento_id' IS NOT NULL);
    DELETE FROM public.ocs_aviamento_itens
      WHERE oc_aviamento_id = v_oc_id AND NOT (id = ANY(v_keep));

    -- [leves L9] preco: numero no payload = grava; chave presente vazia/nula OU aviamento trocado = preco do cadastro de
    -- hoje (o da COR > 0, senao o geral - P-216 A); chave AUSENTE (tela antiga) com o mesmo aviamento = mantem o gravado.
    FOR r IN SELECT e FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
             WHERE e->>'id' IS NOT NULL AND e->>'aviamento_id' IS NOT NULL
    LOOP
      UPDATE public.ocs_aviamento_itens it SET
        aviamento_id = (r->>'aviamento_id')::uuid,
        variante_aviamento_id = NULLIF(r->>'variante_aviamento_id','')::uuid,
        quantidade_pedida = (r->>'quantidade_pedida')::numeric,
        quantidade_recebida = (r->>'quantidade_recebida')::numeric,
        cancelado = COALESCE((r->>'cancelado')::boolean, false),
        preco = CASE
                  WHEN NULLIF(r->>'preco','') IS NOT NULL THEN (r->>'preco')::numeric
                  WHEN r ? 'preco' OR it.aviamento_id IS DISTINCT FROM (r->>'aviamento_id')::uuid
                    THEN (SELECT COALESCE(CASE WHEN va.preco > 0 THEN va.preco END, a.preco)
                            FROM public.aviamentos a
                            LEFT JOIN public.variantes_aviamento va
                              ON va.id = NULLIF(r->>'variante_aviamento_id','')::uuid AND va.aviamento_id = a.id
                           WHERE a.id = (r->>'aviamento_id')::uuid)
                  ELSE it.preco
                END
      WHERE it.id = (r->>'id')::uuid AND it.oc_aviamento_id = v_oc_id;
    END LOOP;

    INSERT INTO public.ocs_aviamento_itens
      (oc_aviamento_id, aviamento_id, variante_aviamento_id, quantidade_pedida, quantidade_recebida, cancelado, preco)
    SELECT v_oc_id, (e->>'aviamento_id')::uuid, NULLIF(e->>'variante_aviamento_id','')::uuid,
           (e->>'quantidade_pedida')::numeric,
           (e->>'quantidade_recebida')::numeric, COALESCE((e->>'cancelado')::boolean, false),
           COALESCE(NULLIF(e->>'preco','')::numeric,
                    (SELECT COALESCE(CASE WHEN va.preco > 0 THEN va.preco END, a.preco)
                       FROM public.aviamentos a
                       LEFT JOIN public.variantes_aviamento va
                         ON va.id = NULLIF(e->>'variante_aviamento_id','')::uuid AND va.aviamento_id = a.id
                      WHERE a.id = (e->>'aviamento_id')::uuid))
    FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
    WHERE e->>'id' IS NULL AND e->>'aviamento_id' IS NOT NULL;

    -- update da OC (dispara o trigger já com itens corretos)
    UPDATE public.ocs_aviamento SET
      numero_pedido = _oc->>'numero_pedido',
      responsavel_nome = _oc->>'responsavel_nome',
      empresa_id = (_oc->>'empresa_id')::uuid,
      representante_id = (_oc->>'representante_id')::uuid,
      data_pedido = (_oc->>'data_pedido')::date,
      data_prevista_entrega = (_oc->>'data_prevista_entrega')::date,
      data_entrega = (_oc->>'data_entrega')::date,
      prazo_pagamento = _oc->>'prazo_pagamento',
      quantidade_prazos = COALESCE((_oc->>'quantidade_prazos')::int, 1),
      nf_url = _oc->>'nf_url',
      parcelas_recebimento = COALESCE(_oc->'parcelas_recebimento', '[]'::jsonb),
      data_nota_entrada = CASE WHEN _oc ? 'data_nota_entrada' THEN NULLIF(_oc->>'data_nota_entrada', '')::date ELSE data_nota_entrada END,  -- chave ausente (front antigo) = mantém
      status = v_status
    WHERE id = v_oc_id;
  END IF;

  -- Recalcula parcelas quando recebida (preserva pagas; o trigger não regenera se já existe).
  IF v_recebido THEN
    PERFORM public._recalcular_parcelas_core(v_oc_id, 'aviamento');
  END IF;

  -- [auditoria global] 1 registro `editou` por Salvar, so se algum item foi acrescentado, tirado ou mudado (nao critico: se falhar, o Salvar da OC segue)
  PERFORM public._audit_oc_itens_registrar('aviamento', v_oc_id, v_aud_itens);
  RETURN v_oc_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.salvar_oc_etiqueta(_oc_id uuid, _oc jsonb, _itens jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_oc_id uuid := _oc_id;
  v_status text := COALESCE(_oc->>'status', 'encomendado');
  v_recebido boolean := (_oc->>'status' = 'recebido');
  v_keep uuid[];
  v_num text;
  r jsonb;
  v_aud_itens jsonb := '{}'::jsonb;  -- [auditoria global] foto dos itens de ANTES do Salvar (so a auditoria usa)
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  IF NOT public.tenant_module_enabled('entrada_saida') THEN
    RAISE EXCEPTION 'Módulo entrada_saida não habilitado' USING ERRCODE='42501';
  END IF;
  -- [seg s3a] permissao de PAGINA no servidor (Reforco de seguranca S3a, P-231 = D2 A): exige EDITAR entrada_oc_insumo.
  PERFORM public._seg_exige_pagina('entrada_oc_insumo');
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant';
  END IF;
  -- [auditoria global] a foto dos itens ANTES de gravar qualquer coisa (OC nova = foto vazia); depois do Salvar a _audit_oc_itens_registrar compara e grava 1 registro so se algum item mudou
  v_aud_itens := public._audit_oc_itens_foto('insumo', _oc_id);

  -- trava otimista (Fase 3) — P0409 se outra pessoa salvou no meio. _rev_base null = bypass.
  IF _rev_base IS NOT NULL THEN
    DECLARE v_rev int;
    BEGIN
      SELECT rev INTO v_rev FROM public.ocs_etiqueta
        WHERE id = _oc_id AND (tenant_id = v_tenant OR public.is_super_admin())
        FOR UPDATE;
      IF v_rev IS DISTINCT FROM _rev_base THEN
        RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa'
          USING ERRCODE = 'P0409';
      END IF;
    END;
  END IF;

  -- itens só de insumo da loja (IDOR)
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
    JOIN public.etiquetas et ON et.id = (e->>'etiqueta_id')::uuid
    WHERE e->>'etiqueta_id' IS NOT NULL AND et.tenant_id IS DISTINCT FROM v_tenant
  ) THEN
    RAISE EXCEPTION 'Insumo de outra loja não pode ser adicionado à OC.';
  END IF;

  -- [camada C1 / P-77 A] estado completo VAZIO com itens no servidor = recusa (nada e apagado), a nao ser com a marca
  -- explicita "apagar tudo" (_oc->'_apagar_itens' = true; a tela so manda depois do "Apagar todos os N itens?").
  IF _oc_id IS NOT NULL
     AND (CASE jsonb_typeof(COALESCE(_itens, '[]'::jsonb)) WHEN 'array' THEN jsonb_array_length(COALESCE(_itens, '[]'::jsonb)) = 0 ELSE false END)
     AND COALESCE(_oc->>'_apagar_itens', '') <> 'true'
     AND EXISTS (SELECT 1 FROM public.ocs_etiqueta o JOIN public.ocs_etiqueta_itens i ON i.oc_etiqueta_id = o.id
                  WHERE o.id = _oc_id AND (o.tenant_id = v_tenant OR public.is_super_admin())) THEN
    RAISE EXCEPTION 'estado_vazio_recusado: itens_oc %',
      (SELECT count(*) FROM public.ocs_etiqueta_itens WHERE oc_etiqueta_id = _oc_id) USING ERRCODE = 'P0001';
  END IF;
  IF v_oc_id IS NULL THEN
    v_num := _oc->>'numero_pedido';
    IF v_num IS NOT NULL AND v_num <> '' THEN
      WHILE EXISTS (SELECT 1 FROM public.ocs_etiqueta WHERE tenant_id = v_tenant AND numero_pedido = v_num) LOOP
        v_num := regexp_replace(v_num, '\d+$', lpad(((regexp_replace(v_num,'^.*\D',''))::bigint + 1)::text, 5, '0'));
      END LOOP;
    END IF;

    INSERT INTO public.ocs_etiqueta
      (tenant_id, numero_pedido, responsavel_nome, empresa_id, representante_id, data_pedido, data_prevista_entrega,
       data_entrega, prazo_pagamento, quantidade_prazos, nf_url, nfs, parcelas_recebimento, status, data_nota_entrada)
    VALUES
      (v_tenant, v_num, _oc->>'responsavel_nome', (_oc->>'empresa_id')::uuid, (_oc->>'representante_id')::uuid,
       (_oc->>'data_pedido')::date, (_oc->>'data_prevista_entrega')::date, (_oc->>'data_entrega')::date,
       _oc->>'prazo_pagamento', COALESCE((_oc->>'quantidade_prazos')::int,1), _oc->>'nf_url',
       COALESCE(_oc->'nfs','[]'::jsonb), COALESCE(_oc->'parcelas_recebimento','[]'::jsonb), 'encomendado',
       NULLIF(_oc->>'data_nota_entrada', '')::date)
    RETURNING id INTO v_oc_id;

    INSERT INTO public.ocs_etiqueta_itens
      (oc_etiqueta_id, etiqueta_id, variante_etiqueta_id, quantidade_pedida, quantidade_recebida, preco, cancelado)
    SELECT v_oc_id, (e->>'etiqueta_id')::uuid, NULLIF(e->>'variante_etiqueta_id','')::uuid,
           (e->>'quantidade_pedida')::numeric, (e->>'quantidade_recebida')::numeric,
           NULLIF(e->>'preco','')::numeric, COALESCE((e->>'cancelado')::boolean,false)
    FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
    WHERE e->>'etiqueta_id' IS NOT NULL;

    IF v_recebido THEN UPDATE public.ocs_etiqueta SET status = 'recebido' WHERE id = v_oc_id; END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.ocs_etiqueta WHERE id = v_oc_id AND (tenant_id = v_tenant OR public.is_super_admin())) THEN
      RAISE EXCEPTION 'OC não encontrada ou sem permissão';
    END IF;
    -- [seg s6] (Reforco de seguranca S6, P-236 = D7 A) o Salvar NUNCA faz uma OC recebida voltar: so o "Desmarcar recebimento"
    -- (desmarcar_recebimento_oc*) desfaz o recebimento. Trava a linha (2 abas: B recebeu enquanto A editava -> A e recusado).
    IF (SELECT o.status FROM public.ocs_etiqueta o WHERE o.id = v_oc_id FOR UPDATE) = 'recebido'
       AND v_status IS DISTINCT FROM 'recebido' THEN
      RAISE EXCEPTION 'oc_recebida_so_desmarcar: OC recebida so volta a encomendada pelo Desmarcar recebimento' USING ERRCODE = 'P0001';
    END IF;

    v_keep := ARRAY(SELECT (e->>'id')::uuid FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
                    WHERE e->>'id' IS NOT NULL AND e->>'etiqueta_id' IS NOT NULL);
    DELETE FROM public.ocs_etiqueta_itens WHERE oc_etiqueta_id = v_oc_id AND NOT (id = ANY(v_keep));

    FOR r IN SELECT e FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
             WHERE e->>'id' IS NOT NULL AND e->>'etiqueta_id' IS NOT NULL
    LOOP
      UPDATE public.ocs_etiqueta_itens SET
        etiqueta_id = (r->>'etiqueta_id')::uuid,
        variante_etiqueta_id = NULLIF(r->>'variante_etiqueta_id','')::uuid,
        quantidade_pedida = (r->>'quantidade_pedida')::numeric,
        quantidade_recebida = (r->>'quantidade_recebida')::numeric,
        preco = NULLIF(r->>'preco','')::numeric,
        cancelado = COALESCE((r->>'cancelado')::boolean,false)
      WHERE id = (r->>'id')::uuid AND oc_etiqueta_id = v_oc_id;
    END LOOP;

    INSERT INTO public.ocs_etiqueta_itens
      (oc_etiqueta_id, etiqueta_id, variante_etiqueta_id, quantidade_pedida, quantidade_recebida, preco, cancelado)
    SELECT v_oc_id, (e->>'etiqueta_id')::uuid, NULLIF(e->>'variante_etiqueta_id','')::uuid,
           (e->>'quantidade_pedida')::numeric, (e->>'quantidade_recebida')::numeric,
           NULLIF(e->>'preco','')::numeric, COALESCE((e->>'cancelado')::boolean,false)
    FROM jsonb_array_elements(COALESCE(_itens,'[]'::jsonb)) e
    WHERE e->>'id' IS NULL AND e->>'etiqueta_id' IS NOT NULL;

    UPDATE public.ocs_etiqueta SET
      numero_pedido = _oc->>'numero_pedido',
      responsavel_nome = _oc->>'responsavel_nome',
      empresa_id = (_oc->>'empresa_id')::uuid,
      representante_id = (_oc->>'representante_id')::uuid,
      data_pedido = (_oc->>'data_pedido')::date,
      data_prevista_entrega = (_oc->>'data_prevista_entrega')::date,
      data_entrega = (_oc->>'data_entrega')::date,
      prazo_pagamento = _oc->>'prazo_pagamento',
      quantidade_prazos = COALESCE((_oc->>'quantidade_prazos')::int,1),
      nf_url = _oc->>'nf_url',
      nfs = COALESCE(_oc->'nfs','[]'::jsonb),
      parcelas_recebimento = COALESCE(_oc->'parcelas_recebimento','[]'::jsonb),
      data_nota_entrada = CASE WHEN _oc ? 'data_nota_entrada' THEN NULLIF(_oc->>'data_nota_entrada', '')::date ELSE data_nota_entrada END,  -- chave ausente (front antigo) = mantém
      status = v_status
    WHERE id = v_oc_id;
  END IF;

  IF v_recebido THEN PERFORM public.recalcular_parcelas_etiqueta(v_oc_id); END IF;
  -- [auditoria global] 1 registro `editou` por Salvar, so se algum item foi acrescentado, tirado ou mudado (nao critico: se falhar, o Salvar da OC segue)
  PERFORM public._audit_oc_itens_registrar('insumo', v_oc_id, v_aud_itens);
  RETURN v_oc_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reset_loja(_tenant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Apenas super_admin pode resetar uma loja' USING ERRCODE = '42501';
  END IF;
  IF _tenant_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = _tenant_id) THEN
    RAISE EXCEPTION 'Loja não encontrada';
  END IF;
  PERFORM public._wipe_tenant_core(_tenant_id, false);
  PERFORM public._seed_tenant_defaults(_tenant_id);
  -- [auditoria global] o MESMO registro de antes (acao 'resetar', entidade Loja, tabela tenants, sem loja), agora com verbo `editou`, origem, motivo e salvar_id; o autor sai de _audit_autor
  -- (a mesma regra de todos os registros: quem fez + nome). O texto de `acao` NAO muda: a tela e o leitor contam com ele.
  INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, verbo, origem, motivo, salvar_id)
  SELECT NULL, a.user_id, CASE WHEN a.origem = 'sistema' THEN NULL ELSE a.nome END,
         'resetar', 'Loja', 'tenants', _tenant_id, 'Resetou Loja "' || coalesce(t.nome, '') || '"',
         'editou', a.origem, a.motivo, a.salvar_id
  FROM public.tenants t, public._audit_autor() a WHERE t.id = _tenant_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.regerar_skus_loja_aplicar(_tenant_id uuid, _itens jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c_teto constant integer := 50;
  v_it jsonb;
  v_r jsonb;
  v_resultados jsonb := '[]'::jsonb;
  v_trilhas jsonb := '{}'::jsonb;
  v_gravados integer := 0;
  v_desatualizados integer := 0;
  v_pulados integer := 0;
  v_erros integer := 0;
  v_nome text;
BEGIN
  PERFORM public._regerar_guarda_admin(_tenant_id);
  IF _itens IS NULL OR jsonb_typeof(_itens) <> 'array' OR jsonb_array_length(_itens) = 0 OR jsonb_array_length(_itens) > c_teto
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(_itens) AS x(value)
                 WHERE jsonb_typeof(x.value) <> 'object'
                    OR jsonb_typeof(x.value -> 'modelo_id') IS DISTINCT FROM 'string'
                    OR lower(x.value ->> 'modelo_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    OR jsonb_typeof(x.value -> 'assinatura') IS DISTINCT FROM 'string')
     OR (SELECT count(*) FROM jsonb_array_elements(_itens)) <>
        (SELECT count(DISTINCT lower(x.value ->> 'modelo_id')) FROM jsonb_array_elements(_itens) AS x(value)) THEN
    RAISE EXCEPTION 'itens_invalidos: envie de 1 a 50 produtos, sem repetir' USING ERRCODE = 'P0001';
  END IF;
  FOR v_it IN SELECT x.value FROM jsonb_array_elements(_itens) WITH ORDINALITY AS x(value, n) ORDER BY x.n LOOP
    -- Savepoint por produto: o erro de um nao derruba os outros da pagina. (statement_timeout NAO e capturado por OTHERS:
    -- aborta a pagina inteira, que o front reenvia menor - a aplicacao e idempotente.)
    BEGIN
      v_r := public._regerar_skus_aplicar_item(_tenant_id, (v_it ->> 'modelo_id')::uuid, v_it ->> 'assinatura');
    EXCEPTION
      WHEN SQLSTATE 'P0409' THEN
        v_r := jsonb_build_object('modelo_id', v_it ->> 'modelo_id', 'estado', 'desatualizado');
      WHEN OTHERS THEN
        v_r := jsonb_build_object('modelo_id', v_it ->> 'modelo_id', 'estado', 'erro', 'codigo', SQLSTATE, 'detalhe', left(SQLERRM, 200));
    END;
    IF v_r ->> 'estado' = 'gravado' THEN
      v_gravados := v_gravados + 1;
      v_trilhas := v_trilhas || jsonb_build_object(
        coalesce(v_r ->> 'nome', 'produto') || ' (' || coalesce(nullif(v_r ->> 'ref', ''), 'sem REF') || ') #' || left(v_r ->> 'modelo_id', 8),
        v_r -> 'trilha');
    ELSIF v_r ->> 'estado' = 'desatualizado' THEN
      v_desatualizados := v_desatualizados + 1;
    ELSIF v_r ->> 'estado' = 'pulado' THEN
      v_pulados := v_pulados + 1;
    ELSE
      v_erros := v_erros + 1;
    END IF;
    v_resultados := v_resultados || jsonb_build_array(v_r - 'trilha');
  END LOOP;
  IF v_gravados > 0 THEN
    SELECT coalesce(u.nome, u.email) INTO v_nome FROM public.users u WHERE u.id = auth.uid();
    -- [auditoria global] o MESMO registro-resumo de antes (acao 'regerar_skus_loja', entidade SKU, tabela modelo_skus), agora com verbo `editou`, origem, motivo e salvar_id;
    -- o autor sai de _audit_autor. O texto de `acao` NAO muda.
    INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, verbo, origem, motivo, salvar_id)
    SELECT _tenant_id, a.user_id, CASE WHEN a.origem = 'sistema' THEN NULL ELSE a.nome END, 'regerar_skus_loja', 'SKU', 'modelo_skus', NULL,
           format('Regerou os SKUs de %s produto(s) (lote da loja)', v_gravados), v_trilhas,
           'editou', a.origem, a.motivo, a.salvar_id
      FROM public._audit_autor() a;
  END IF;
  RETURN jsonb_build_object('resultados', v_resultados, 'gravados', v_gravados, 'desatualizados', v_desatualizados,
                            'pulados', v_pulados, 'erros', v_erros);
END
$function$;

CREATE OR REPLACE FUNCTION public.salvar_mix_padrao(_id uuid, _nome text, _linhas jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid := _id; v_lin jsonb; v_i int := 0; v_rev int; v_tenant uuid; v_antes jsonb := '{}'::jsonb;
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  if not public.tenant_module_enabled('otb') then raise exception 'Módulo otb não habilitado' using errcode='42501'; end if;
  -- [auditoria global, R2-I1] DEFINER: exige pagina OTB, trava loja e valida linhas da propria loja (ou globais)
  perform public._seg_exige_pagina('otb');
  v_tenant := public.get_user_tenant_id();
  if v_tenant is null or v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Sem tenant' using errcode='42501';
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(_linhas,'[]'::jsonb)) v
    where nullif(v->>'linha_id','') is not null
      and not exists (select 1 from public.linhas l where l.id = (v->>'linha_id')::uuid and coalesce(l.tenant_id, v_tenant) = v_tenant)
  ) then
    raise exception 'Linha de outra loja no padrão do mix.' using errcode='42501';
  end if;
  if coalesce(btrim(_nome), '') = '' then raise exception 'Informe o nome do padrão.'; end if;

  -- Cada linha só pode aparecer UMA vez no padrão.
  if exists (
    select 1 from (
      select v->>'linha_id' lid, count(*) c
      from jsonb_array_elements(coalesce(_linhas,'[]'::jsonb)) v
      where nullif(v->>'linha_id','') is not null group by 1 having count(*) > 1
    ) x
  ) then raise exception 'Linha repetida no padrão — cada linha só pode aparecer uma vez.'; end if;

  if v_id is null then
    insert into public.mix_padroes (tenant_id, nome) values (v_tenant, _nome) returning id into v_id;
  else
    -- trava otimista (Fase 3) — P0409 se outra pessoa salvou no meio. _rev_base null = bypass.
    if _rev_base is not null then
      select rev into v_rev from public.mix_padroes where id = v_id and tenant_id = v_tenant for update;
      if v_rev is distinct from _rev_base then
        raise exception 'conflito_versao: o registro foi salvo por outra pessoa' using errcode='P0409';
      end if;
    end if;
    update public.mix_padroes set nome = _nome where id = v_id and tenant_id = v_tenant;
    if not found then raise exception 'Padrão não encontrado.'; end if;
    -- [auditoria global, R2-I1] foto das linhas ANTES de apagar e regravar
    v_antes := public._audit_secao_foto('mix_padrao', jsonb_build_object('id', v_id));
    delete from public.mix_padrao_linhas where padrao_id = v_id;
  end if;

  for v_lin in select value from jsonb_array_elements(coalesce(_linhas, '[]'::jsonb)) loop
    insert into public.mix_padrao_linhas (tenant_id, padrao_id, linha_id, num_modelos, a_parte, prof_cor, cores, preco_min, preco_max, ordem)
    values (v_tenant, v_id, nullif(v_lin->>'linha_id','')::uuid,
            greatest(0, coalesce((v_lin->>'num_modelos')::int, 0)),
            coalesce((v_lin->>'a_parte')::boolean, false),
            greatest(0, coalesce((v_lin->>'prof_cor')::int, 0)),
            greatest(0, coalesce((v_lin->>'cores')::int, 0)),
            greatest(0, coalesce((v_lin->>'preco_min')::numeric, 0)),
            greatest(0, coalesce((v_lin->>'preco_max')::numeric, 0)),
            v_i);
    v_i := v_i + 1;
  end loop;
  perform public._audit_secao_registrar('mix_padrao', jsonb_build_object('id', v_id), v_antes);
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.salvar_colecao_pv(_id uuid, _header jsonb, _subcolecoes jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid := _id; v_sub jsonb; v_item jsonb; v_sub_id uuid; v_pid uuid;
  v_si int := 0; v_ii int;
  v_n_sub int; v_n_distintos int;
  v_claimed uuid[] := '{}';
  v_orfa text;
  v_rev_base int := nullif(_header->>'rev_base','')::int;
  v_rev int;
  v_tenant uuid;
  v_antes jsonb := '{}'::jsonb;
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  if not public.tenant_module_enabled('otb') then raise exception 'Módulo otb não habilitado' using errcode='42501'; end if;
  -- [auditoria global, R2-I1] DEFINER: exige pagina OTB, trava loja e valida cadastros da propria loja (mes/ano aceitam global)
  perform public._seg_exige_pagina('otb');
  v_tenant := public.get_user_tenant_id();
  if v_tenant is null or v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Sem tenant' using errcode='42501';
  end if;
  if nullif(_header->>'mes_id','') is not null
     and not exists (select 1 from public.meses where id = (_header->>'mes_id')::uuid and coalesce(tenant_id, v_tenant) = v_tenant) then
    raise exception 'Mês de outra loja na coleção.' using errcode='42501';
  end if;
  if nullif(_header->>'ano_id','') is not null
     and not exists (select 1 from public.anos where id = (_header->>'ano_id')::uuid and coalesce(tenant_id, v_tenant) = v_tenant) then
    raise exception 'Ano de outra loja na coleção.' using errcode='42501';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(coalesce(_subcolecoes,'[]'::jsonb)) s
    cross join lateral jsonb_array_elements(coalesce(s.value->'itens','[]'::jsonb)) it
    where nullif(it.value->>'linha_id','') is not null
      and not exists (select 1 from public.linhas l where l.id = (it.value->>'linha_id')::uuid and coalesce(l.tenant_id, v_tenant) = v_tenant)
  ) then
    raise exception 'Linha de outra loja na coleção.' using errcode='42501';
  end if;
  if coalesce(btrim(_header->>'nome'), '') = '' then raise exception 'Informe o nome da coleção.'; end if;

  if exists (select 1 from jsonb_array_elements(coalesce(_subcolecoes,'[]'::jsonb)) e where coalesce(btrim(e.value->>'nome'),'') = '') then
    raise exception 'Cada subcoleção precisa de um nome.';
  end if;
  select count(*), count(distinct lower(btrim(e.value->>'nome'))) into v_n_sub, v_n_distintos
    from jsonb_array_elements(coalesce(_subcolecoes,'[]'::jsonb)) e;
  if v_n_sub <> v_n_distintos then raise exception 'Há subcoleções com o mesmo nome — use nomes distintos.'; end if;
  if nullif(_header->>'mix_padrao_id','') is not null
     and not exists (select 1 from public.mix_padroes where id = (_header->>'mix_padrao_id')::uuid and tenant_id = public.get_user_tenant_id()) then
    raise exception 'Padrão do mix inválido.';
  end if;

  if v_id is null then
    insert into public.colecoes (tenant_id, nome, tipo, mes_id, ano_id, mix_padrao_id, poder_venda_meta, perda_markup, status)
    values (v_tenant, _header->>'nome', 'poder_venda', nullif(_header->>'mes_id','')::uuid, nullif(_header->>'ano_id','')::uuid,
            nullif(_header->>'mix_padrao_id','')::uuid, nullif(_header->>'poder_venda_meta','')::numeric,
            greatest(0, coalesce((_header->>'perda_markup')::numeric, 25)), 'rascunho')
    returning id into v_id;
  else
    -- trava otimista (Fase 3) — P0409 se outra pessoa salvou no meio. rev_base null = bypass.
    if v_rev_base is not null then
      select otb_rev into v_rev from public.colecoes where id = v_id and tipo = 'poder_venda' and tenant_id = v_tenant for update;
      if v_rev is distinct from v_rev_base then
        raise exception 'conflito_versao: o registro foi salvo por outra pessoa' using errcode='P0409';
      end if;
    end if;
    update public.colecoes set
      nome = _header->>'nome', mes_id = nullif(_header->>'mes_id','')::uuid, ano_id = nullif(_header->>'ano_id','')::uuid,
      mix_padrao_id = nullif(_header->>'mix_padrao_id','')::uuid, poder_venda_meta = nullif(_header->>'poder_venda_meta','')::numeric,
      perda_markup = greatest(0, coalesce((_header->>'perda_markup')::numeric, 25))
    where id = v_id and tipo = 'poder_venda' and tenant_id = v_tenant;
    if not found then raise exception 'Coleção não encontrada.'; end if;
    -- [auditoria global, R2-I1] foto dos itens de poder de venda ANTES de apagar e regravar
    v_antes := public._audit_secao_foto('colecao_pv', jsonb_build_object('id', v_id));
    -- Itens (filhos das subcoleções) são derivados/baratos: regrava do zero.
    delete from public.colecao_pv_itens where colecao_id = v_id;
  end if;

  -- UPSERT das subcoleções PRESERVANDO IDs (NÃO apaga+reinsere — isso cascateava plan_tecido).
  for v_sub in select value from jsonb_array_elements(coalesce(_subcolecoes, '[]'::jsonb)) loop
    v_pid := nullif(v_sub->>'id','')::uuid;
    v_sub_id := null;
    if v_pid is not null and exists (select 1 from public.colecao_subcolecoes where id = v_pid and colecao_id = v_id) then
      v_sub_id := v_pid;                                  -- casa por id
    else
      select cs.id into v_sub_id from public.colecao_subcolecoes cs  -- na falta, casa por nome
       where cs.colecao_id = v_id and lower(btrim(cs.nome)) = lower(btrim(v_sub->>'nome'))
         and not (cs.id = any(v_claimed))
       order by cs.ordem limit 1;
    end if;

    if v_sub_id is not null then
      update public.colecao_subcolecoes set
        nome = btrim(v_sub->>'nome'), ordem = v_si,
        data_lancamento = nullif(v_sub->>'data_lancamento','')::date,
        datas_semanas = coalesce(v_sub->'datas_semanas', '{}'::jsonb),
        semanas = coalesce((select array_agg(x::int order by x::int) from jsonb_array_elements_text(coalesce(v_sub->'semanas','[]'::jsonb)) x), '{}'::int[])
      where id = v_sub_id;
    else
      insert into public.colecao_subcolecoes (tenant_id, colecao_id, nome, ordem, data_lancamento, datas_semanas, semanas)
      values (v_tenant, v_id, btrim(v_sub->>'nome'), v_si, nullif(v_sub->>'data_lancamento','')::date,
              coalesce(v_sub->'datas_semanas', '{}'::jsonb),
              coalesce((select array_agg(x::int order by x::int) from jsonb_array_elements_text(coalesce(v_sub->'semanas','[]'::jsonb)) x), '{}'::int[]))
      returning id into v_sub_id;
    end if;
    v_claimed := v_claimed || v_sub_id;
    v_si := v_si + 1;

    v_ii := 0;
    for v_item in select value from jsonb_array_elements(coalesce(v_sub->'itens', '[]'::jsonb)) loop
      insert into public.colecao_pv_itens (tenant_id, colecao_id, subcolecao_id, linha_id, a_parte, prof_cor, cores,
        preco_min, preco_max, qtd_semanas, ordem)
      values (v_tenant, v_id, v_sub_id, nullif(v_item->>'linha_id','')::uuid,
              coalesce((v_item->>'a_parte')::boolean, false),
              greatest(0, coalesce((v_item->>'prof_cor')::int, 0)), greatest(0, coalesce((v_item->>'cores')::int, 0)),
              greatest(0, coalesce((v_item->>'preco_min')::numeric, 0)), greatest(0, coalesce((v_item->>'preco_max')::numeric, 0)),
              coalesce(v_item->'qtd_semanas', '{}'::jsonb), v_ii);
      v_ii := v_ii + 1;
    end loop;
  end loop;

  -- Remoções: subcoleção que existia e não foi reivindicada. Bloqueia se tem Plan. Tecido.
  select cs.nome into v_orfa
    from public.colecao_subcolecoes cs
    join public.plan_tecido_subcolecoes pts on pts.subcolecao_id = cs.id
   where cs.colecao_id = v_id and not (cs.id = any(v_claimed))
   order by cs.ordem limit 1;
  if v_orfa is not null then
    raise exception 'A subcoleção "%" tem Planejamento de Tecido vinculado — remova o planejamento dela antes de excluí-la.', v_orfa using errcode='P0001';
  end if;
  delete from public.colecao_subcolecoes where colecao_id = v_id and not (id = any(v_claimed));

  perform public._audit_secao_registrar('colecao_pv', jsonb_build_object('id', v_id), v_antes);
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public._salvar_etiquetas_modelo_core(_modelo_id uuid, _etiquetas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  r record;
  v_manter uuid[] := '{}';
  v_novo uuid;
  -- [auditoria global, R2-M2] estado ANTERIOR por etiqueta_id|cor_id -> {c: consumo, l: loss_percent}; cala o gatilho de linha modelo_etiquetas so aqui dentro
  v_aud_antes jsonb;
  v_aud_diff jsonb;
  v_sil text;
BEGIN
  IF jsonb_typeof(_etiquetas) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'etiquetas_invalidas: esperado uma lista' USING ERRCODE = 'P0001';
  END IF;

  SELECT m.tenant_id INTO v_tenant FROM public.modelos m WHERE m.id = _modelo_id;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;

  -- [fechamento Task 3] custo fechado trava a composicao do custo (RPC de ficha, DEFINER - a trava mora DENTRO).
  -- Permite o aplicador de custo (GUC app.custo_sistema='on'); recusa escrita de usuario (auth.uid()) com custo fechado.
  PERFORM public._custo_fechado_barra(_modelo_id, true);

  -- [auditoria global, R2-M2] fotografa o estado ANTERIOR (consumo + loss_percent por etiqueta_id|cor_id) e cala o gatilho de linha modelo_etiquetas (evita registro em dobro)
  SELECT jsonb_object_agg(etiqueta_id::text||'|'||COALESCE(cor_id::text,'-'), jsonb_build_object('c', consumo, 'l', loss_percent))
    INTO v_aud_antes FROM public.modelo_etiquetas WHERE modelo_id = _modelo_id;
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN 'modelo_etiquetas' ELSE v_sil || ',modelo_etiquetas' END, true);

  -- Linhas validas, com a posicao entre as validas (planoEtiquetas: numero = i + 1 sobre o filtro).
  FOR r IN
    SELECT
      NULLIF(x.e->>'id', '')::uuid                                   AS id,
      (x.e->>'etiqueta_id')::uuid                                    AS etiqueta_id,
      NULLIF(x.e->>'cor_id', '')::uuid                               AS cor_id,
      row_number() OVER (ORDER BY x.ord)::int                        AS numero,
      round(COALESCE(NULLIF(x.e->>'consumo', '')::numeric, 0), 4)        AS consumo,
      round(COALESCE(NULLIF(x.e->>'loss_percent', '')::numeric, 0), 2)   AS loss_percent,
      round(COALESCE(NULLIF(x.e->>'custo_previsto', '')::numeric, 0), 2) AS custo_previsto
    FROM jsonb_array_elements(_etiquetas) WITH ORDINALITY AS x(e, ord)
    WHERE NULLIF(x.e->>'etiqueta_id', '') IS NOT NULL
    ORDER BY x.ord
  LOOP
    IF r.id IS NOT NULL THEN
      v_manter := v_manter || r.id;
      UPDATE public.modelo_etiquetas me
         SET etiqueta_id = r.etiqueta_id, cor_id = r.cor_id, numero = r.numero,
             consumo = r.consumo, loss_percent = r.loss_percent, custo_previsto = r.custo_previsto
       WHERE me.id = r.id AND me.modelo_id = _modelo_id
         AND (me.etiqueta_id IS DISTINCT FROM r.etiqueta_id OR me.cor_id IS DISTINCT FROM r.cor_id
              OR me.numero IS DISTINCT FROM r.numero OR me.consumo IS DISTINCT FROM r.consumo
              OR me.loss_percent IS DISTINCT FROM r.loss_percent OR me.custo_previsto IS DISTINCT FROM r.custo_previsto);
      IF NOT FOUND AND NOT EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.id = r.id AND me.modelo_id = _modelo_id) THEN
        -- id que nao e deste modelo (ou sumiu): nunca grava calado nem recria com outro id.
        RAISE EXCEPTION 'nao_encontrado: etiqueta' USING ERRCODE = 'P0002';
      END IF;
    ELSE
      INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, cor_id, numero, consumo, loss_percent, custo_previsto)
      VALUES (v_tenant, _modelo_id, r.etiqueta_id, r.cor_id, r.numero, r.consumo, r.loss_percent, r.custo_previsto)
      RETURNING id INTO v_novo;
      -- a linha recem-criada tambem e "mantida" (senao o DELETE abaixo a apagaria).
      v_manter := v_manter || v_novo;
    END IF;
  END LOOP;

  -- Apaga so as linhas DESTE modelo que o estado completo nao manteve.
  DELETE FROM public.modelo_etiquetas me
   WHERE me.modelo_id = _modelo_id AND NOT (me.id = ANY (v_manter));
  PERFORM set_config('app.audit_silencio', v_sil, true);

  -- [auditoria global, R2-M2] DIFF RESUMIDO dos Insumos (consumo + perda % por etiqueta_id|cor_id; nomes so da loja do card). Protegido: nunca derruba o Salvar.
  BEGIN
    WITH antes AS (SELECT COALESCE(v_aud_antes, '{}'::jsonb) m),
         depois AS (SELECT COALESCE(jsonb_object_agg(etiqueta_id::text||'|'||COALESCE(cor_id::text,'-'), jsonb_build_object('c', consumo, 'l', loss_percent)), '{}'::jsonb) m
                    FROM public.modelo_etiquetas WHERE modelo_id = _modelo_id),
         chaves AS (SELECT DISTINCT k FROM antes a, depois d, jsonb_object_keys(a.m || d.m) k),
         rot AS (
           SELECT k,
                  'Insumo ' || COALESCE((SELECT e.nome FROM public.etiquetas e WHERE e.id = split_part(k,'|',1)::uuid AND coalesce(e.tenant_id, v_tenant) = v_tenant), '(cadastro não encontrado)')
                    || CASE WHEN split_part(k,'|',2) <> '-'
                            THEN ' (' || COALESCE((SELECT c.nome FROM public.cores c WHERE c.id = split_part(k,'|',2)::uuid AND coalesce(c.tenant_id, v_tenant) = v_tenant), '(cadastro não encontrado)') || ')'
                            ELSE '' END AS base,
                  (SELECT (m->k->'c')::numeric FROM antes) AS c_de,
                  (SELECT (m->k->'c')::numeric FROM depois) AS c_para,
                  (SELECT (m->k->'l')::numeric FROM antes) AS l_de,
                  (SELECT (m->k->'l')::numeric FROM depois) AS l_para
             FROM chaves
         ),
         linhas AS (
           SELECT base || ' · consumo' AS chave, jsonb_build_object('de', c_de, 'para', c_para) AS val FROM rot WHERE c_de IS DISTINCT FROM c_para
           UNION ALL
           SELECT base || ' · perda (%)' AS chave, jsonb_build_object('de', l_de, 'para', l_para) AS val FROM rot WHERE l_de IS DISTINCT FROM l_para
         )
    SELECT jsonb_object_agg(chave, val) INTO v_aud_diff FROM linhas;
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Insumos', 'modelo_etiquetas', v_aud_diff);
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o Salvar
  END;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.salvar_mix_padrao(uuid,text,jsonb,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_mix_padrao(uuid,text,jsonb,integer) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.salvar_colecao_pv(uuid,jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_colecao_pv(uuid,jsonb,jsonb) TO authenticated, service_role;

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.set_user_permissions(uuid,uuid,jsonb)', '7216399024d4fc2a01f726bf2f8a95cb', 'set_user_permissions', true, 1),
      ('public.salvar_papel(uuid,uuid,text,text,jsonb)', '4bb5049a62c38f58b1ab47b325270049', 'salvar_papel', true, 1),
      ('public.aprovar_servico_mo(uuid,uuid,boolean,text)', '719b5aab87af9b6b01ab295f5b6b4f84', 'aprovar_servico_mo', true, 1),
      ('public.reprocessar_faltas_corte(uuid)', '47a852b5ba5e19c9d654af85602aed3e', 'reprocessar_faltas_corte', true, 1),
      ('public.integracao_gerar_json_confirmar(uuid,jsonb)', 'f2c7b948efd447c7a9ce8849327f5266', 'integracao_gerar_json_confirmar', true, 1),
      ('public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)', '9e71aba7c5cb8a06adc6614799c43144', 'salvar_plan_tecido_cards', true, 1),
      ('public.excluir_loja(uuid)', 'b67e0568e8d5de6572ff0c38ec20796f', 'excluir_loja', true, 1),
      ('public.excluir_papel(uuid,uuid)', '2d43168924e7fcebc0541f469c96d00a', 'excluir_papel', true, 1),
      ('public._markup_arquitetura_salvar_core(uuid,text,uuid,uuid,uuid,uuid,numeric[],jsonb)', '0bdc663da768f1feda8f97e425c8f947', '_markup_arquitetura_salvar_core', false, 1),
      ('public._armario_salvar_core(uuid,uuid,uuid,text,integer,text,jsonb)', '8c0dd1c2d498ccfc5f5a3d5d89039ef1', '_armario_salvar_core', false, 1),
      ('public._armario_duplicar_core(uuid,text)', 'eb902c14c16bf6e77ab85f4377ddcf94', '_armario_duplicar_core', false, 1),
      ('public.otb_salvar_colecao(jsonb)', 'a5caeaf4b83076383728492441ff9292', 'otb_salvar_colecao', true, 1),
      ('public.set_artigo_categorias(uuid,jsonb)', '5d71a78c2232bfafcb300d8296fea004', 'set_artigo_categorias', true, 1),
      ('public.set_empresa_categorias(jsonb,uuid[])', 'f01e1a7e9fe9a56198fd66f486ec6af2', 'set_empresa_categorias', true, 1),
      ('public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)', '9c0db62ca8417051100e8de3efeb3a93', '_salvar_oc_tecido_core', false, 1),
      ('public._salvar_oc_aviamento_core(uuid,jsonb,jsonb,integer)', '464fc1048adf62c7f5724f4e13892dce', '_salvar_oc_aviamento_core', false, 2),
      ('public.salvar_oc_etiqueta(uuid,jsonb,jsonb,integer)', 'aaa03e0ff0f1f3128ed4ba59115afaf6', 'salvar_oc_etiqueta', true, 2),
      ('public.reset_loja(uuid)', '9273eca4b4db53175006da8e6d16e714', 'reset_loja', true, 1),
      ('public.regerar_skus_loja_aplicar(uuid,jsonb)', 'f911af1bf50c83d5104be804abfc6ee0', 'regerar_skus_loja_aplicar', true, 1),
      ('public.salvar_mix_padrao(uuid,text,jsonb,integer)', '9e0aa471e133594bb743b67cb3c92cf3', 'salvar_mix_padrao', true, 1),
      ('public.salvar_colecao_pv(uuid,jsonb,jsonb)', '9f08a7c014ea52915ea73c1faff1eb3c', 'salvar_colecao_pv', true, 1),
      ('public._salvar_etiquetas_modelo_core(uuid,jsonb)', 'a20ff847fb9d2b923d372c2c62f536d1', '_salvar_etiquetas_modelo_core', false, 1),
      ('public._audit_perms_snap(text,uuid)', 'd0d6a1776f74b84002fb3cfd10dc0f0b', '_audit_perms_snap', false, 1),
      ('public._audit_perms_dif(jsonb,jsonb)', '0f087083b54bb3879ee4ac0419125c72', '_audit_perms_dif', false, 1),
      ('public._audit_oc_itens_foto(text,uuid)', 'a2c60382a4ffceba2e27226fe8a14267', '_audit_oc_itens_foto', false, 1),
      ('public._audit_oc_itens_registrar(text,uuid,jsonb)', 'ce862598467b450bce9a94c7ff877933', '_audit_oc_itens_registrar', false, 1),
      ('public._audit_oc_itens_excluida(text,uuid)', 'a8d8ef077e92344a140dc224ca3559a0', '_audit_oc_itens_excluida', false, 1),
      ('public._audit_secao_foto(text,jsonb)', '0deba8ed65728a939900f57505500de4', '_audit_secao_foto', false, 1),
      ('public._audit_secao_registrar(text,jsonb,jsonb)', 'c9f1039175509464381939f52c08b39d', '_audit_secao_registrar', false, 1)
    ) AS x(sig, depois, nome, rpc, n) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) <> r.depois THEN
      RAISE EXCEPTION 'audg640_pos: % ficou com md5 diferente do esperado', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = r.nome) > r.n THEN
      RAISE EXCEPTION 'audg640_pos: % tem mais assinaturas do que o esperado (%)', r.nome, r.n USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0)
       OR has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE')
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE')
       OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE') IS DISTINCT FROM r.rpc THEN
      RAISE EXCEPTION 'audg640_pos: % com EXECUTE diferente do esperado (RPC: authenticated + service_role; auxiliar: so service_role)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
