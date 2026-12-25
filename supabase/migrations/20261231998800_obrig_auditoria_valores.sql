-- Campos obrigatorios em 2 niveis (Deploy E), Task 8B (BANCO): a Auditoria passa a MOSTRAR, para quem nao ve custo, a coluna escolhida de cada campo obrigatorio e a lista dos campos que a loja pode exigir.
-- Origem: decisao do coordenador (Task 8, revisao I-2): os valores de `tenant_config.obrig_colunas` (campo -> coluna do quadro), `tenant_config.obrig_exige_envio` (sim/nao) e `tenant_config_obrig_permitidos.campos`
-- (nomes de campos do catalogo) NAO sao custo; aparecem para todos que veem a Auditoria (mesmo precedente do adesivo do Mural, 991000). Hoje a tela mostrava "sem permissao para ver valores" a quem nao ve custo.
-- A mascara mora no BANCO: a funcao `_auditoria_numjson_ok` so deixa passar NUMERO, JSON ou LISTA de uma coluna que esta na lista segura de 'tabela.coluna' (fail closed: o que ela nao conhece some).
--
-- O QUE MUDA (UMA funcao, so catalogo):
--   1) `_auditoria_numjson_ok(text,text)`: CREATE OR REPLACE com o texto EXATO da 991000 (o que esta no ar desde o 68o deploy) e 2 itens a mais no FIM da lista de 'tabela.coluna' (mesma linha, mesma ordem do espelho
--      NUMJSON_PERMITIDAS em src/lib/auditoria/mascara.ts):
--        tenant_config.obrig_colunas                 - JSON: o mapa {proprio: {campo: coluna}, comprado: {campo: coluna}} (nomes de campos do catalogo e chaves de colunas do quadro);
--        tenant_config_obrig_permitidos.campos        - lista de texto: as chaves dos campos que a loja pode exigir.
--      `tenant_config.obrig_exige_envio` (sim/nao) NAO entra na lista de proposito: e booleano e este crivo so julga NUMERO, JSON e LISTA, entao o valor dele ja aparecia para todos; listar uma coluna booleana aqui seria
--      texto morto (e o teste de deriva exige que toda coluna da lista seja numerica, JSON ou lista no catalogo). O teste desta migration prova que o booleano aparece.
--      Nada mais muda: o resto da lista, os finais de rotulo, a versao da grade, o SKU e a Versao do card ficam como estavam. Continuam ESCONDIDOS de quem nao ve custo: todo o dinheiro, qualquer outra coluna JSON/lista
--      e `obrig_colunas`/`campos` de OUTRA tabela (a lista e por 'tabela.coluna': `tenant_config.campos` e `integracao_config.campos` nao passam). Dentro do JSON liberado o crivo por NOME continua valendo: uma chave
--      com palavra de dinheiro (os 3 campos `preco_*` do catalogo) segue escondida individualmente.
--   Quem ve custo (admin da loja, super admin e quem tem a secao de custos) recebe EXATAMENTE o que recebia: a lista so afeta quem nao ve custo.
--   A ACL e a mesma (EXECUTE so service_role; sem PUBLIC, anon nem authenticated); a funcao segue pura (IMMUTABLE), sem SECURITY DEFINER.
--
-- DEPENDENCIAS: a 991000 do Mural (a funcao esta no texto dela ou ja no desta migration; outro texto = recusa). NAO exige as tabelas dos campos obrigatorios (so ensina nomes a uma lista), mas o kit a aplica DEPOIS da 993000.
-- NAO MEXE EM tabela, gatilho nem outra funcao: so `_auditoria_numjson_ok`.
-- DEPLOY: banco ANTES do site; site velho + banco novo = inofensivo (so mostra mais). Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS: nenhuma de tabela (CREATE OR REPLACE FUNCTION so mexe no catalogo); lock_timeout 1500ms: 55P03 = nada mudou, rodar de novo. Qualquer hora. Idempotente: aceita reaplicar sobre o DEPOIS.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._auditoria_numjson_ok(text,text)   ANTES af1eb24268cb6096a3fa01631495b4fc (a da 991000)  DEPOIS 9f2df31547925d63339f9a6c07c6f309   (o _down devolve o ANTES)
-- ====================================================================================
-- ATENCAO (LIFO): com esta viva o md5 da funcao NAO e o da 991000: o `_down` da 991000 (e reaplicar ou desfazer a 650000) RECUSA - desfaca ESTA antes (supabase/rollback/20261231998800_obrig_auditoria_valores_down.sql).
-- O texto desta funcao cita a tabela e as colunas dos campos obrigatorios: o `_down_drop` da 993000 RECUSA enquanto ela estiver viva - rode o `_down` desta antes. Tambem cita as tabelas do Mural (como a 991000): o `_down_drop`
-- da 950000 so passa depois do `_down` da 991000, que so passa depois do desta.
-- Volta: supabase/rollback/20261231998800_obrig_auditoria_valores_down.sql (devolve a funcao ao texto EXATO da 991000; nenhum dado muda). Ordem LIFO: SITE primeiro, depois ESTE, depois o da 998700 e os anteriores da fila dos
-- campos obrigatorios, e so depois o `_down` da 991000.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: a funcao existe e esta no texto da 991000 (ANTES) ou ja no desta migration (DEPOIS); outro texto = outra frente mexeu
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public._auditoria_numjson_ok(text,text)') IS NULL THEN
    RAISE EXCEPTION 'obrig_auditoria_valores_dep: public._auditoria_numjson_ok(text,text) ausente - aplique antes a 20261231991000_mural_auditoria (nada foi mudado)' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._auditoria_numjson_ok(text,text)')));
  IF v NOT IN ('af1eb24268cb6096a3fa01631495b4fc', '9f2df31547925d63339f9a6c07c6f309') THEN
    RAISE EXCEPTION 'obrig_auditoria_valores_dep: public._auditoria_numjson_ok(text,text) com texto inesperado (md5 %) - outra frente mexeu; confira e gere de novo (nada foi mudado)', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) _auditoria_numjson_ok: o texto da 991000 + os 2 itens dos campos obrigatorios no fim da lista de 'tabela.coluna'
-- ======================================================================================================================================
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
    RETURN (_tabela || '.' || v_k) = ANY (ARRAY['artigos.largura_estimada', 'artigos.rendimento', 'artigos.rev', 'aviamentos.largura_exata', 'aviamentos.largura_exata_vazado', 'cad.deficit_corte', 'cad.proporcoes_replanejadas', 'cad.rev', 'categorias_produto.sla_oficina', 'categorias_terceirizado.ordem', 'colecoes.otb_rev', 'colecoes.plan_rev', 'controle_qualidade.datas_conserto_pos', 'controle_qualidade.fotografado_variantes', 'controle_qualidade.fotografado_variantes_pos', 'controle_qualidade.pecas_faltantes', 'controle_qualidade.pecas_incompletas', 'controle_qualidade.pecas_sem_etiqueta', 'controle_qualidade.rev', 'controle_qualidade.shooting_variantes', 'direcionamento.ecommerce', 'direcionamento.ecommerce_total', 'direcionamento.grade_real_total', 'direcionamento.loja_fisica', 'direcionamento.loja_fisica_total', 'direcionamento.real', 'direcionamento.variante_numero', 'direcionamento_lojas.grades', 'direcionamento_lojas.variante_numero', 'estoque_peca_teste_baixas.quantidade', 'estoque_tecido_baixas.quantidade', 'lancamento_opcoes.numero', 'lojas_direcionamento.ordem', 'modelo_peca_teste_mini_linhas.a_enviar', 'modelo_peca_teste_mini_linhas.b_a_enviar', 'modelo_peca_teste_mini_linhas.b_baixado', 'modelo_peca_teste_mini_linhas.b_consumo', 'modelo_peca_teste_mini_linhas.b_faltou', 'modelo_peca_teste_mini_linhas.b_fontes', 'modelo_peca_teste_mini_linhas.b_loss_percent', 'modelo_peca_teste_mini_linhas.b_necessaria', 'modelo_peca_teste_mini_linhas.consumo', 'modelo_peca_teste_mini_linhas.loss_percent', 'modelo_peca_teste_tentativas.numero', 'modelo_peca_teste_tentativas.rev', 'modelos.altura_cm', 'modelos.comprimento_cm', 'modelos.largura_cm', 'modelos.peso_kg', 'modelos.proporcoes', 'modelos.rev', 'modelos.revisao_pendente', 'modelos.versao', 'ocs_aviamento.quantidade_prazos', 'ocs_aviamento.rev', 'ocs_aviamento_itens.quantidade_pedida', 'ocs_aviamento_itens.quantidade_recebida', 'ocs_etiqueta.quantidade_prazos', 'ocs_etiqueta.rev', 'ocs_etiqueta_itens.quantidade_pedida', 'ocs_etiqueta_itens.quantidade_recebida', 'ocs_importado.grade_detalhe', 'ocs_importado.grade_proporcao', 'ocs_importado.qtd_total', 'ocs_importado.rev', 'ocs_importado.variantes', 'ocs_importado_itens.grade_detalhe', 'ocs_importado_itens.grade_proporcao', 'ocs_importado_itens.ordem', 'ocs_importado_itens.qtd_total', 'ocs_importado_itens.variantes', 'ocs_p_acabado.grade_detalhe', 'ocs_p_acabado.grade_proporcao', 'ocs_p_acabado.parcelas_entrega', 'ocs_p_acabado.qtd_total', 'ocs_p_acabado.rev', 'ocs_p_acabado.variantes', 'ocs_p_acabado_itens.grade_detalhe', 'ocs_p_acabado_itens.grade_proporcao', 'ocs_p_acabado_itens.ordem', 'ocs_p_acabado_itens.qtd_total', 'ocs_p_acabado_itens.variantes', 'ocs_tecido.entrada_mes', 'ocs_tecido.quantidade_prazos', 'ocs_tecido.rev', 'ocs_tecido_itens.quantidade_pedida', 'ocs_tecido_itens.quantidade_recebida', 'ordens_saida_aviamento.numero', 'ordens_saida_aviamento_itens.baixa', 'ordens_saida_aviamento_itens.reserva', 'ordens_saida_tecido.numero', 'parcelas.dias_offset', 'parcelas.numero_parcela', 'parcelas_servico.numero_parcela', 'producao_oficina.quantidade_defeito', 'producao_oficina.quantidade_enviada', 'producao_oficina.quantidade_recebida', 'producao_terceirizados.aviamentos_enviados', 'producao_terceirizados.grade_detalhe', 'producao_terceirizados.numero_parcelas', 'producao_terceirizados.quantidade_defeito', 'producao_terceirizados.quantidade_enviada', 'producao_terceirizados.quantidade_recebida', 'producao_terceirizados.rev', 'producao_terceirizados.tecidos_enviados', 'produtos_acabados.grade_proporcao', 'produtos_acabados.qtd_total', 'produtos_acabados.rev', 'produtos_importados.grade_proporcao', 'produtos_importados.peso_kg', 'produtos_importados.qtd_total', 'produtos_importados.rev', 'subcategorias1_produto.sla_oficina', 'tenant_config.campos_editaveis', 'tenant_config.confeccao_prioridade', 'tenant_config.direcionamento_leitura', 'tenant_config.direcionamento_regras', 'tenant_config.estoque_critico_aviamento', 'tenant_config.estoque_critico_threshold', 'tenant_config.etapas_acabamento', 'tenant_config.etapas_pl_kanban', 'tenant_config.etapas_pl_requisitos', 'tenant_config.explosao_requisitos', 'tenant_config.insumos_padrao', 'tenant_config.kanban_requisitos', 'tenant_config.kanban_requisitos_excecoes', 'tenant_config.kanban_transicoes', 'tenant_config.leadtime', 'tenant_config.loss_padrao', 'tenant_config.modules', 'tenant_config.pcp_etapas', 'tenant_config.ref_config', 'tenant_config.revenda_campos', 'tenant_config.revenda_kanban_colunas', 'tenant_config.revenda_kanban_requisitos', 'tenant_config.revenda_kanban_transicoes', 'tenant_config.sku_config', 'tenant_config.status_kanban', 'tenant_config.tab_labels', 'tenant_config.tamanhos_grade', 'tenant_config.tamanhos_sku', 'variantes_tecido.enderecos', 'armarios.colunas', 'armarios.ordem', 'artigos.etiqueta_lavagem_urls', 'colecao_mixes.ordem', 'colecao_subcolecoes.datas_semanas', 'colecao_subcolecoes.ordem', 'colecao_subcolecoes.semanas', 'enderecamento_tecido.quantidade', 'mix_padroes.rev', 'modelo_etiquetas.consumo', 'modelo_etiquetas.loss_percent', 'modelo_etiquetas.numero', 'modelo_observacoes.ordem', 'modelos.fotos_modelo', 'modelos.fotos_referencia', 'modelos.tecidos_planejados', 'ocs_aviamento.nfs', 'ocs_aviamento.parcelas_recebimento', 'ocs_etiqueta.nfs', 'ocs_etiqueta.parcelas_recebimento', 'ocs_tecido.etiqueta_lavagem_urls', 'ocs_tecido.nf_historico', 'ocs_tecido.nfs', 'ocs_tecido.parcelas_recebimento', 'ocs_tecido_itens.artigo_numero', 'ocs_tecido_itens.rendimento', 'ocs_tecido_itens.rolos_planejados', 'producao_terceirizados.nf_entrada', 'producao_terceirizados.nf_saida', 'mural_adesivos.x', 'mural_adesivos.y', 'mural_adesivos.largura', 'mural_adesivos.altura', 'mural_referencias_arranjo.fotos_na_ordem', 'mural_referencias_arranjo.escondeu', 'mural_referencias_arranjo.voltou_a_mostrar', 'mural_referencias_arranjo.adicionou', 'mural_referencias_arranjo.removeu', 'tenant_config.obrig_colunas', 'tenant_config_obrig_permitidos.campos']);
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

-- ======================================================================================================================================
-- 2) POS-CONDICOES
-- ======================================================================================================================================
DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._auditoria_numjson_ok(text,text)'))) IS DISTINCT FROM '9f2df31547925d63339f9a6c07c6f309' THEN
    RAISE EXCEPTION 'obrig_auditoria_valores_pos: public._auditoria_numjson_ok(text,text) nao ficou no DEPOIS esperado' USING ERRCODE = 'P0001';
  END IF;
  -- pura e fechada: IMMUTABLE, sem SECURITY DEFINER, search_path fixo; EXECUTE so service_role
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._auditoria_numjson_ok(text,text)') AND NOT p.prosecdef AND p.provolatile = 'i' AND p.proconfig = ARRAY['search_path=public'])
     OR has_function_privilege('anon', 'public._auditoria_numjson_ok(text,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._auditoria_numjson_ok(text,text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public._auditoria_numjson_ok(text,text)', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure('public._auditoria_numjson_ok(text,text)') AND a.grantee = 0) THEN
    RAISE EXCEPTION 'obrig_auditoria_valores_pos: public._auditoria_numjson_ok(text,text) fora do padrao (pura, IMMUTABLE, EXECUTE so service_role)' USING ERRCODE = 'P0001';
  END IF;
  -- o que muda: as 2 chaves passam; o que nao muda: a mesma coluna/chave em OUTRA tabela, outras colunas da mesma tabela e o dinheiro seguem escondidos; o que ja passava segue passando
  IF NOT (public._auditoria_numjson_ok('tenant_config', 'obrig_colunas') AND public._auditoria_numjson_ok('tenant_config_obrig_permitidos', 'campos')) THEN
    RAISE EXCEPTION 'obrig_auditoria_valores_pos: as 2 chaves dos campos obrigatorios nao passaram a ser permitidas' USING ERRCODE = 'P0001';
  END IF;
  IF public._auditoria_numjson_ok('tenant_config', 'campos') OR public._auditoria_numjson_ok('integracao_config', 'campos') OR public._auditoria_numjson_ok('modelos', 'obrig_colunas')
     OR public._auditoria_numjson_ok('tenant_config_obrig_permitidos', 'obrig_colunas') OR public._auditoria_numjson_ok('tenant_config_obrig_permitidos', 'tenant_id')
     OR public._auditoria_numjson_ok('modelos', 'preco_venda') OR public._auditoria_numjson_ok('produtos_acabados', 'insumos_total')
     OR NOT public._auditoria_numjson_ok('modelos', 'peso_kg') OR NOT public._auditoria_numjson_ok('mural_adesivos', 'x') OR NOT public._auditoria_numjson_ok('modelos', U&'Vers\00E3o') THEN
    RAISE EXCEPTION 'obrig_auditoria_valores_pos: a lista permitida mudou alem das 2 chaves dos campos obrigatorios' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
