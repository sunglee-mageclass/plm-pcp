-- CQ DO PCP (Deploy F / 71o), Auditoria: mostra as medidas em cm (producao_cq_pcp.linhas) e a revisao (producao_cq_pcp.rev) para quem nao ve custo.
-- As medidas em centimetros e o contador de revisao do CQ do PCP NAO sao custo: aparecem para todos que veem a Auditoria e o Historico do produto.
-- Os 4 interruptores booleanos tenant_config.cq_pcp_* nao entram nesta lista porque _auditoria_numjson_ok so julga NUMERO, JSON e LISTA (booleanos ja aparecem).
--
-- O QUE MUDA (UMA funcao, so catalogo):
--   1) _auditoria_numjson_ok(text,text): CREATE OR REPLACE com o texto EXATO da 998800 (no ar desde o 70o deploy) e 2 itens a mais no FIM da lista de 'tabela.coluna'
--      (mesma linha, mesma ordem do espelho NUMJSON_PERMITIDAS em src/lib/auditoria/mascara.ts):
--        producao_cq_pcp.linhas  - JSON: lista de linhas da tabela "Medidas da Peca" [{chave, rotulo, manual, medidas:[{tam, cm}]}];
--        producao_cq_pcp.rev     - inteiro: contador de revisao do registro.
--   ACL preservada (EXECUTE so service_role; sem PUBLIC, anon nem authenticated); IMMUTABLE, sem SECURITY DEFINER.
--
-- DEPENDENCIAS: a 998800 dos campos obrigatorios (a funcao esta no texto dela ou ja no desta migration; outro texto = recusa).
-- NAO MEXE EM tabela, gatilho nem outra funcao: so _auditoria_numjson_ok.
-- DEPLOY: banco ANTES do site. Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- TRAVAS: nenhuma de tabela (CREATE OR REPLACE FUNCTION so mexe no catalogo); lock_timeout 1500ms. Idempotente.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._auditoria_numjson_ok(text,text)   ANTES 9f2df31547925d63339f9a6c07c6f309 (a da 998800)  DEPOIS 0562e18ff1e07b580e26f0fa6b83721f   (o _down devolve o ANTES)
-- ====================================================================================
-- ATENCAO (LIFO): com esta viva o md5 da funcao NAO e o da 998800: o _down da 998800 (e o _down_drop da 999900, cuja guarda varre prosrc por producao_cq_pcp) RECUSA -
-- desfaca ESTA antes (supabase/rollback/20261231999910_cq_pcp_auditoria_valores_down.sql).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public._auditoria_numjson_ok(text,text)') IS NULL THEN
    RAISE EXCEPTION 'cq_pcp_auditoria_valores_dep: public._auditoria_numjson_ok(text,text) ausente - aplique antes a 20261231998800_obrig_auditoria_valores (nada foi mudado)' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._auditoria_numjson_ok(text,text)')));
  IF v NOT IN ('9f2df31547925d63339f9a6c07c6f309', '0562e18ff1e07b580e26f0fa6b83721f') THEN
    RAISE EXCEPTION 'cq_pcp_auditoria_valores_dep: public._auditoria_numjson_ok(text,text) com texto inesperado (md5 %) - outra frente mexeu; confira e gere de novo (nada foi mudado)', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- _auditoria_numjson_ok
CREATE OR REPLACE FUNCTION public._auditoria_numjson_ok(_tabela text, _chave text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_k text;
  v_n text;
  v_suf text;
BEGIN
  -- LISTA PERMITIDA (fail closed) para um valor NUMERO ou JSON no de->para de quem nao ve custo: so passa o que esta na lista, o resto some (a regra por NOME de coluna deixava
  -- passar dinheiro sem palavra de dinheiro no nome, ex. produtos_acabados.insumos_total). Chave de COLUNA (minuscula, sem espaco; linhas de gatilho): 'tabela.coluna' da lista
  -- (colunas numericas e JSON das tabelas auditadas, uma a uma; o teste de deriva compara com o catalogo). Chave de ROTULO (linhas de secao/acao): o FINAL do rotulo (depois de
  -- middle dot, travessao ou dois-pontos) na lista de contagens, consumos e quantidades; 'Grade v1 PP'/'v1 PP'; SKU ('... #1a2b3c4d') so em modelo_skus. Chave nula ou vazia = nao. Pura.
  IF _tabela IS NULL OR _chave IS NULL OR btrim(_chave) = '' THEN
    RETURN false;
  END IF;
  v_k := btrim(_chave);
  IF v_k ~ '^[a-z_][a-z0-9_]*$' THEN
    RETURN (_tabela || '.' || v_k) = ANY (ARRAY['artigos.largura_estimada', 'artigos.rendimento', 'artigos.rev', 'aviamentos.largura_exata', 'aviamentos.largura_exata_vazado', 'cad.deficit_corte', 'cad.proporcoes_replanejadas', 'cad.rev', 'categorias_produto.sla_oficina', 'categorias_terceirizado.ordem', 'colecoes.otb_rev', 'colecoes.plan_rev', 'controle_qualidade.datas_conserto_pos', 'controle_qualidade.fotografado_variantes', 'controle_qualidade.fotografado_variantes_pos', 'controle_qualidade.pecas_faltantes', 'controle_qualidade.pecas_incompletas', 'controle_qualidade.pecas_sem_etiqueta', 'controle_qualidade.rev', 'controle_qualidade.shooting_variantes', 'direcionamento.ecommerce', 'direcionamento.ecommerce_total', 'direcionamento.grade_real_total', 'direcionamento.loja_fisica', 'direcionamento.loja_fisica_total', 'direcionamento.real', 'direcionamento.variante_numero', 'direcionamento_lojas.grades', 'direcionamento_lojas.variante_numero', 'estoque_peca_teste_baixas.quantidade', 'estoque_tecido_baixas.quantidade', 'lancamento_opcoes.numero', 'lojas_direcionamento.ordem', 'modelo_peca_teste_mini_linhas.a_enviar', 'modelo_peca_teste_mini_linhas.b_a_enviar', 'modelo_peca_teste_mini_linhas.b_baixado', 'modelo_peca_teste_mini_linhas.b_consumo', 'modelo_peca_teste_mini_linhas.b_faltou', 'modelo_peca_teste_mini_linhas.b_fontes', 'modelo_peca_teste_mini_linhas.b_loss_percent', 'modelo_peca_teste_mini_linhas.b_necessaria', 'modelo_peca_teste_mini_linhas.consumo', 'modelo_peca_teste_mini_linhas.loss_percent', 'modelo_peca_teste_tentativas.numero', 'modelo_peca_teste_tentativas.rev', 'modelos.altura_cm', 'modelos.comprimento_cm', 'modelos.largura_cm', 'modelos.peso_kg', 'modelos.proporcoes', 'modelos.rev', 'modelos.revisao_pendente', 'modelos.versao', 'ocs_aviamento.quantidade_prazos', 'ocs_aviamento.rev', 'ocs_aviamento_itens.quantidade_pedida', 'ocs_aviamento_itens.quantidade_recebida', 'ocs_etiqueta.quantidade_prazos', 'ocs_etiqueta.rev', 'ocs_etiqueta_itens.quantidade_pedida', 'ocs_etiqueta_itens.quantidade_recebida', 'ocs_importado.grade_detalhe', 'ocs_importado.grade_proporcao', 'ocs_importado.qtd_total', 'ocs_importado.rev', 'ocs_importado.variantes', 'ocs_importado_itens.grade_detalhe', 'ocs_importado_itens.grade_proporcao', 'ocs_importado_itens.ordem', 'ocs_importado_itens.qtd_total', 'ocs_importado_itens.variantes', 'ocs_p_acabado.grade_detalhe', 'ocs_p_acabado.grade_proporcao', 'ocs_p_acabado.parcelas_entrega', 'ocs_p_acabado.qtd_total', 'ocs_p_acabado.rev', 'ocs_p_acabado.variantes', 'ocs_p_acabado_itens.grade_detalhe', 'ocs_p_acabado_itens.grade_proporcao', 'ocs_p_acabado_itens.ordem', 'ocs_p_acabado_itens.qtd_total', 'ocs_p_acabado_itens.variantes', 'ocs_tecido.entrada_mes', 'ocs_tecido.quantidade_prazos', 'ocs_tecido.rev', 'ocs_tecido_itens.quantidade_pedida', 'ocs_tecido_itens.quantidade_recebida', 'ordens_saida_aviamento.numero', 'ordens_saida_aviamento_itens.baixa', 'ordens_saida_aviamento_itens.reserva', 'ordens_saida_tecido.numero', 'parcelas.dias_offset', 'parcelas.numero_parcela', 'parcelas_servico.numero_parcela', 'producao_oficina.quantidade_defeito', 'producao_oficina.quantidade_enviada', 'producao_oficina.quantidade_recebida', 'producao_terceirizados.aviamentos_enviados', 'producao_terceirizados.grade_detalhe', 'producao_terceirizados.numero_parcelas', 'producao_terceirizados.quantidade_defeito', 'producao_terceirizados.quantidade_enviada', 'producao_terceirizados.quantidade_recebida', 'producao_terceirizados.rev', 'producao_terceirizados.tecidos_enviados', 'produtos_acabados.grade_proporcao', 'produtos_acabados.qtd_total', 'produtos_acabados.rev', 'produtos_importados.grade_proporcao', 'produtos_importados.peso_kg', 'produtos_importados.qtd_total', 'produtos_importados.rev', 'subcategorias1_produto.sla_oficina', 'tenant_config.campos_editaveis', 'tenant_config.confeccao_prioridade', 'tenant_config.direcionamento_leitura', 'tenant_config.direcionamento_regras', 'tenant_config.estoque_critico_aviamento', 'tenant_config.estoque_critico_threshold', 'tenant_config.etapas_acabamento', 'tenant_config.etapas_pl_kanban', 'tenant_config.etapas_pl_requisitos', 'tenant_config.explosao_requisitos', 'tenant_config.insumos_padrao', 'tenant_config.kanban_requisitos', 'tenant_config.kanban_requisitos_excecoes', 'tenant_config.kanban_transicoes', 'tenant_config.leadtime', 'tenant_config.loss_padrao', 'tenant_config.modules', 'tenant_config.pcp_etapas', 'tenant_config.ref_config', 'tenant_config.revenda_campos', 'tenant_config.revenda_kanban_colunas', 'tenant_config.revenda_kanban_requisitos', 'tenant_config.revenda_kanban_transicoes', 'tenant_config.sku_config', 'tenant_config.status_kanban', 'tenant_config.tab_labels', 'tenant_config.tamanhos_grade', 'tenant_config.tamanhos_sku', 'variantes_tecido.enderecos', 'armarios.colunas', 'armarios.ordem', 'artigos.etiqueta_lavagem_urls', 'colecao_mixes.ordem', 'colecao_subcolecoes.datas_semanas', 'colecao_subcolecoes.ordem', 'colecao_subcolecoes.semanas', 'enderecamento_tecido.quantidade', 'mix_padroes.rev', 'modelo_etiquetas.consumo', 'modelo_etiquetas.loss_percent', 'modelo_etiquetas.numero', 'modelo_observacoes.ordem', 'modelos.fotos_modelo', 'modelos.fotos_referencia', 'modelos.tecidos_planejados', 'ocs_aviamento.nfs', 'ocs_aviamento.parcelas_recebimento', 'ocs_etiqueta.nfs', 'ocs_etiqueta.parcelas_recebimento', 'ocs_tecido.etiqueta_lavagem_urls', 'ocs_tecido.nf_historico', 'ocs_tecido.nfs', 'ocs_tecido.parcelas_recebimento', 'ocs_tecido_itens.artigo_numero', 'ocs_tecido_itens.rendimento', 'ocs_tecido_itens.rolos_planejados', 'producao_terceirizados.nf_entrada', 'producao_terceirizados.nf_saida', 'mural_adesivos.x', 'mural_adesivos.y', 'mural_adesivos.largura', 'mural_adesivos.altura', 'mural_referencias_arranjo.fotos_na_ordem', 'mural_referencias_arranjo.escondeu', 'mural_referencias_arranjo.voltou_a_mostrar', 'mural_referencias_arranjo.adicionou', 'mural_referencias_arranjo.removeu', 'tenant_config.obrig_colunas', 'tenant_config_obrig_permitidos.campos', 'producao_cq_pcp.linhas', 'producao_cq_pcp.rev']);
  END IF;
  v_n := lower(translate(v_k, U&'\00C1\00C0\00C2\00C3\00C4\00C9\00C8\00CA\00CB\00CD\00CC\00CE\00CF\00D3\00D2\00D4\00D5\00D6\00DA\00D9\00DB\00DC\00C7\00E1\00E0\00E2\00E3\00E4\00E9\00E8\00EA\00EB\00ED\00EC\00EE\00EF\00F3\00F2\00F4\00F5\00F6\00FA\00F9\00FB\00FC\00E7', 'AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc'));
  v_n := replace(replace(v_n, chr(183), '|'), chr(8212), '|');
  v_suf := v_n;
  IF position('|' IN v_n) > 0 THEN
    v_suf := btrim((regexp_match(v_n, '\|([^|]*)$'))[1]);
  ELSIF position(': ' IN v_n) > 0 THEN
    v_suf := btrim((regexp_match(v_n, ':\s([^:]*)$'))[1]);
  END IF;
  RETURN v_suf = ANY (ARRAY['consumo', 'perda (%)', 'qtd folhas', 'metragem planejada', 'tamanho da folha', 'a enviar', 'a separar', 'enviada (m)', 'baixada (m)', 'falta (m)', 'variantes', 'processadas', 'cads', 'metros', 'adiadas', 'erros', 'cads com falta', 'produtos novos', 'produtos relidos', 'fotos descartadas', 'fotos ausentes', 'cards enviados', 'cards pulados', 'avisos', 'quantidade pedida', 'quantidade recebida', 'rendimento', 'rolos planejados', 'linhas exportadas', 'filtros usados'])
      OR v_n ~ '^(grade )?v[0-9]+ [^ ]+$'
      OR (_tabela = 'modelo_skus' AND v_k ~ '#[0-9a-f]{8}$')
      OR (_tabela = 'modelos' AND v_k = U&'Vers\00E3o');
END
$function$;

REVOKE EXECUTE ON FUNCTION public._auditoria_numjson_ok(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_numjson_ok(text,text) TO service_role;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._auditoria_numjson_ok(text,text)'))) IS DISTINCT FROM '0562e18ff1e07b580e26f0fa6b83721f' THEN
    RAISE EXCEPTION 'cq_pcp_auditoria_valores_pos: public._auditoria_numjson_ok(text,text) nao ficou no DEPOIS esperado' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._auditoria_numjson_ok(text,text)') AND NOT p.prosecdef AND p.provolatile = 'i' AND p.proconfig = ARRAY['search_path=public'])
     OR has_function_privilege('anon', 'public._auditoria_numjson_ok(text,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._auditoria_numjson_ok(text,text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public._auditoria_numjson_ok(text,text)', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure('public._auditoria_numjson_ok(text,text)') AND a.grantee = 0) THEN
    RAISE EXCEPTION 'cq_pcp_auditoria_valores_pos: public._auditoria_numjson_ok(text,text) fora do padrao (pura, IMMUTABLE, EXECUTE so service_role)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (public._auditoria_numjson_ok('producao_cq_pcp', 'linhas') AND public._auditoria_numjson_ok('producao_cq_pcp', 'rev')) THEN
    RAISE EXCEPTION 'cq_pcp_auditoria_valores_pos: as 2 chaves de producao_cq_pcp nao passaram a ser permitidas' USING ERRCODE = 'P0001';
  END IF;
  IF public._auditoria_numjson_ok('modelos', 'linhas') OR public._auditoria_numjson_ok('tenant_config', 'linhas')
     OR public._auditoria_numjson_ok('modelos', 'preco_venda') OR public._auditoria_numjson_ok('produtos_acabados', 'insumos_total')
     OR NOT public._auditoria_numjson_ok('tenant_config', 'obrig_colunas') OR NOT public._auditoria_numjson_ok('modelos', 'peso_kg') THEN
    RAISE EXCEPTION 'cq_pcp_auditoria_valores_pos: a lista permitida mudou alem das 2 chaves de producao_cq_pcp' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
