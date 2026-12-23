-- Mural em Estilo & Engenharia, Tarefa 17D (BANCO): a Auditoria passa a MOSTRAR, para quem nao ve custo, a posicao e o tamanho do adesivo, as listas das fotos de referencia e a VERSAO do card criado pela vaga.
-- Origem: decisao do dono (22/dez): "nao sei o que o custo tem a ver com o adesivo" - x, y, largura e altura do adesivo NAO sao custo e nao podem ficar escondidos de quem nao ve custo.
-- A mascara mora no BANCO: a funcao `_auditoria_numjson_ok` (20261231650000) so deixa passar NUMERO ou JSON de uma coluna que esta na lista segura de 'tabela.coluna' (fail closed: o que
-- ela nao conhece some, porque a regra por nome de coluna ja deixou passar dinheiro). As tabelas do Mural nasceram DEPOIS dela e por isso a Auditoria mostrava `oculto` nessas chaves.
--
-- O QUE MUDA (UMA funcao, so catalogo):
--   1) `_auditoria_numjson_ok(text,text)`: CREATE OR REPLACE com o texto EXATO da 650000, 9 itens a mais no FIM da lista de 'tabela.coluna' (mesma linha, mesma ordem do espelho
--      NUMJSON_PERMITIDAS em src/lib/auditoria/mascara.ts) e UMA condicao a mais no fim do RETURN (item 2):
--        mural_adesivos.x, mural_adesivos.y, mural_adesivos.largura, mural_adesivos.altura                       - posicao e tamanho do adesivo (pixels do quadro);
--        mural_referencias_arranjo.fotos_na_ordem (quantas fotos), .escondeu, .voltou_a_mostrar, .adicionou, .removeu  - as chaves do registro `Fotos de referencia reorganizadas`
--          (feito por `_audit_acao`; sao a CONTAGEM e as LISTAS DE CAMINHOS das fotos: nenhuma e dinheiro).
--   2) CORRECAO DA REVISAO FINAL (A-M1): o registro `Repeticao criada pela vaga do Mural` (tabela `modelos`) grava o NUMERO da versao do card na chave de ROTULO `Versao` (com til). O final de rotulo `versao` nao esta na
--      lista de finais, entao quem nao ve custo via "valor escondido" no numero da versao. Versao NAO e dinheiro (a mesma decisao do dono sobre o adesivo: "nao sei o que o custo tem a ver"). A funcao ganha UMA condicao no fim do
--      RETURN: `OR (_tabela = 'modelos' AND v_k = U&'Vers\00E3o')` = o PAR tabela + chave EXATA (nao um final de rotulo valido para qualquer tabela; U& porque o arquivo e ASCII). A coluna `modelos.versao` ja passava;
--      dinheiro e qualquer outra chave de `modelos` seguem escondidos. O espelho no site e `numeroOuJsonPermitido` (mascara.ts).
--      Nada mais muda: o resto da lista, os finais de rotulo, a versao da grade (`v1 PP`) e o SKU ficam como estavam. Continuam ESCONDIDOS de quem nao ve custo: as colunas `rev` do Mural, as colunas
--      `ordem` e `escondidas` do arranjo de fotos (escrita direta no banco, nao pela RPC) e todo o dinheiro de qualquer outra tabela (a lista e por 'tabela.coluna': `x` de outra tabela nao passa).
--      A ACL e a mesma (EXECUTE so service_role; sem PUBLIC, anon nem authenticated); a funcao segue pura (IMMUTABLE), sem SECURITY DEFINER.
--   Quem ve custo (admin da loja, super admin e quem tem a secao de custos) recebe EXATAMENTE o que recebia: a lista so afeta quem nao ve custo.
--
-- DEPENDENCIAS: a 650000 da Auditoria (a funcao existe no texto dela ou ja no desta migration; outro texto = recusa). NAO exige as tabelas do Mural (so ensina nomes a uma lista), mas o kit a aplica DEPOIS da
-- 990000. NAO MEXE EM tabela, gatilho nem outra funcao: so `_auditoria_numjson_ok`.
-- DEPLOY: banco ANTES do site; site velho + banco novo = inofensivo (so mostra mais). Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS: nenhuma de tabela (CREATE OR REPLACE FUNCTION so mexe no catalogo); lock_timeout 1500ms: 55P03 = nada mudou, rodar de novo. Qualquer hora. Idempotente: aceita reaplicar sobre o DEPOIS.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._auditoria_numjson_ok(text,text)   ANTES 174c19ff1ae94ea7658a40e10e1eac09 (a da 650000)  DEPOIS af1eb24268cb6096a3fa01631495b4fc   (o _down devolve o ANTES)
--   TAMBEM ACEITO como ponto de partida (texto SUPERADO desta mesma migration, sem a condicao da Versao): d5137cad461ac8190618dfecb29cc8c9. So a copia local e a previa o tiveram (foi aplicado antes da correcao da revisao final);
--   a producao nunca. A ida troca esse texto pelo DEPOIS e o _down o devolve ao ANTES da 650000.
-- ====================================================================================
-- ATENCAO (LIFO): com esta viva o md5 da funcao NAO e o pinado pela 650000: reaplicar a 650000 ou rodar o `_down` dela RECUSA (audg650_texto / audg650_down_texto) - desfaca ESTA antes. O texto desta funcao
-- tambem cita as tabelas do Mural: o `_down_drop` da 950000 RECUSA ("outras funcoes citam as tabelas do Mural") enquanto ela estiver viva - rode o `_down` desta antes. O espelho nos testes vive em
-- tests/integration/audg-sucessores-md5.ts (MD5_650_SUCESSORES) e em `desfazMuralAreaSePreciso` (audg-helpers.ts).
-- Volta: supabase/rollback/20261231991000_mural_auditoria_down.sql (devolve a funcao ao texto EXATO da 650000; nenhum dado muda) e, so por simetria, o _down_drop (nao apaga nada: so confere que o _down ja rodou).
-- Ordem LIFO: SITE primeiro, depois o `_down` DESTA, depois o da 990000, o da 980000, o da 970000, o da 960000, o da 950000 e o da 940000.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: a funcao existe e esta no texto da 650000 (ANTES), no texto superado desta migration (copia local) ou ja no atual (DEPOIS); outro texto = outra frente mexeu
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public._auditoria_numjson_ok(text,text)') IS NULL THEN
    RAISE EXCEPTION 'mural_auditoria_dep: public._auditoria_numjson_ok(text,text) ausente - aplique antes a 20261231650000_auditoria_leitura (nada foi mudado)' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._auditoria_numjson_ok(text,text)')));
  IF v NOT IN ('174c19ff1ae94ea7658a40e10e1eac09', 'af1eb24268cb6096a3fa01631495b4fc', 'd5137cad461ac8190618dfecb29cc8c9') THEN
    RAISE EXCEPTION 'mural_auditoria_dep: public._auditoria_numjson_ok(text,text) com texto inesperado (md5 %) - outra frente mexeu; confira e gere de novo (nada foi mudado)', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) _auditoria_numjson_ok: o texto da 650000 + os 9 itens no fim da lista de 'tabela.coluna' + a condicao da Versao do card no fim do RETURN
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
    RETURN (_tabela || '.' || v_k) = ANY (ARRAY['artigos.largura_estimada', 'artigos.rendimento', 'artigos.rev', 'aviamentos.largura_exata', 'aviamentos.largura_exata_vazado', 'cad.deficit_corte', 'cad.proporcoes_replanejadas', 'cad.rev', 'categorias_produto.sla_oficina', 'categorias_terceirizado.ordem', 'colecoes.otb_rev', 'colecoes.plan_rev', 'controle_qualidade.datas_conserto_pos', 'controle_qualidade.fotografado_variantes', 'controle_qualidade.fotografado_variantes_pos', 'controle_qualidade.pecas_faltantes', 'controle_qualidade.pecas_incompletas', 'controle_qualidade.pecas_sem_etiqueta', 'controle_qualidade.rev', 'controle_qualidade.shooting_variantes', 'direcionamento.ecommerce', 'direcionamento.ecommerce_total', 'direcionamento.grade_real_total', 'direcionamento.loja_fisica', 'direcionamento.loja_fisica_total', 'direcionamento.real', 'direcionamento.variante_numero', 'direcionamento_lojas.grades', 'direcionamento_lojas.variante_numero', 'estoque_peca_teste_baixas.quantidade', 'estoque_tecido_baixas.quantidade', 'lancamento_opcoes.numero', 'lojas_direcionamento.ordem', 'modelo_peca_teste_mini_linhas.a_enviar', 'modelo_peca_teste_mini_linhas.b_a_enviar', 'modelo_peca_teste_mini_linhas.b_baixado', 'modelo_peca_teste_mini_linhas.b_consumo', 'modelo_peca_teste_mini_linhas.b_faltou', 'modelo_peca_teste_mini_linhas.b_fontes', 'modelo_peca_teste_mini_linhas.b_loss_percent', 'modelo_peca_teste_mini_linhas.b_necessaria', 'modelo_peca_teste_mini_linhas.consumo', 'modelo_peca_teste_mini_linhas.loss_percent', 'modelo_peca_teste_tentativas.numero', 'modelo_peca_teste_tentativas.rev', 'modelos.altura_cm', 'modelos.comprimento_cm', 'modelos.largura_cm', 'modelos.peso_kg', 'modelos.proporcoes', 'modelos.rev', 'modelos.revisao_pendente', 'modelos.versao', 'ocs_aviamento.quantidade_prazos', 'ocs_aviamento.rev', 'ocs_aviamento_itens.quantidade_pedida', 'ocs_aviamento_itens.quantidade_recebida', 'ocs_etiqueta.quantidade_prazos', 'ocs_etiqueta.rev', 'ocs_etiqueta_itens.quantidade_pedida', 'ocs_etiqueta_itens.quantidade_recebida', 'ocs_importado.grade_detalhe', 'ocs_importado.grade_proporcao', 'ocs_importado.qtd_total', 'ocs_importado.rev', 'ocs_importado.variantes', 'ocs_importado_itens.grade_detalhe', 'ocs_importado_itens.grade_proporcao', 'ocs_importado_itens.ordem', 'ocs_importado_itens.qtd_total', 'ocs_importado_itens.variantes', 'ocs_p_acabado.grade_detalhe', 'ocs_p_acabado.grade_proporcao', 'ocs_p_acabado.parcelas_entrega', 'ocs_p_acabado.qtd_total', 'ocs_p_acabado.rev', 'ocs_p_acabado.variantes', 'ocs_p_acabado_itens.grade_detalhe', 'ocs_p_acabado_itens.grade_proporcao', 'ocs_p_acabado_itens.ordem', 'ocs_p_acabado_itens.qtd_total', 'ocs_p_acabado_itens.variantes', 'ocs_tecido.entrada_mes', 'ocs_tecido.quantidade_prazos', 'ocs_tecido.rev', 'ocs_tecido_itens.quantidade_pedida', 'ocs_tecido_itens.quantidade_recebida', 'ordens_saida_aviamento.numero', 'ordens_saida_aviamento_itens.baixa', 'ordens_saida_aviamento_itens.reserva', 'ordens_saida_tecido.numero', 'parcelas.dias_offset', 'parcelas.numero_parcela', 'parcelas_servico.numero_parcela', 'producao_oficina.quantidade_defeito', 'producao_oficina.quantidade_enviada', 'producao_oficina.quantidade_recebida', 'producao_terceirizados.aviamentos_enviados', 'producao_terceirizados.grade_detalhe', 'producao_terceirizados.numero_parcelas', 'producao_terceirizados.quantidade_defeito', 'producao_terceirizados.quantidade_enviada', 'producao_terceirizados.quantidade_recebida', 'producao_terceirizados.rev', 'producao_terceirizados.tecidos_enviados', 'produtos_acabados.grade_proporcao', 'produtos_acabados.qtd_total', 'produtos_acabados.rev', 'produtos_importados.grade_proporcao', 'produtos_importados.peso_kg', 'produtos_importados.qtd_total', 'produtos_importados.rev', 'subcategorias1_produto.sla_oficina', 'tenant_config.campos_editaveis', 'tenant_config.confeccao_prioridade', 'tenant_config.direcionamento_leitura', 'tenant_config.direcionamento_regras', 'tenant_config.estoque_critico_aviamento', 'tenant_config.estoque_critico_threshold', 'tenant_config.etapas_acabamento', 'tenant_config.etapas_pl_kanban', 'tenant_config.etapas_pl_requisitos', 'tenant_config.explosao_requisitos', 'tenant_config.insumos_padrao', 'tenant_config.kanban_requisitos', 'tenant_config.kanban_requisitos_excecoes', 'tenant_config.kanban_transicoes', 'tenant_config.leadtime', 'tenant_config.loss_padrao', 'tenant_config.modules', 'tenant_config.pcp_etapas', 'tenant_config.ref_config', 'tenant_config.revenda_campos', 'tenant_config.revenda_kanban_colunas', 'tenant_config.revenda_kanban_requisitos', 'tenant_config.revenda_kanban_transicoes', 'tenant_config.sku_config', 'tenant_config.status_kanban', 'tenant_config.tab_labels', 'tenant_config.tamanhos_grade', 'tenant_config.tamanhos_sku', 'variantes_tecido.enderecos', 'armarios.colunas', 'armarios.ordem', 'artigos.etiqueta_lavagem_urls', 'colecao_mixes.ordem', 'colecao_subcolecoes.datas_semanas', 'colecao_subcolecoes.ordem', 'colecao_subcolecoes.semanas', 'enderecamento_tecido.quantidade', 'mix_padroes.rev', 'modelo_etiquetas.consumo', 'modelo_etiquetas.loss_percent', 'modelo_etiquetas.numero', 'modelo_observacoes.ordem', 'modelos.fotos_modelo', 'modelos.fotos_referencia', 'modelos.tecidos_planejados', 'ocs_aviamento.nfs', 'ocs_aviamento.parcelas_recebimento', 'ocs_etiqueta.nfs', 'ocs_etiqueta.parcelas_recebimento', 'ocs_tecido.etiqueta_lavagem_urls', 'ocs_tecido.nf_historico', 'ocs_tecido.nfs', 'ocs_tecido.parcelas_recebimento', 'ocs_tecido_itens.artigo_numero', 'ocs_tecido_itens.rendimento', 'ocs_tecido_itens.rolos_planejados', 'producao_terceirizados.nf_entrada', 'producao_terceirizados.nf_saida', 'mural_adesivos.x', 'mural_adesivos.y', 'mural_adesivos.largura', 'mural_adesivos.altura', 'mural_referencias_arranjo.fotos_na_ordem', 'mural_referencias_arranjo.escondeu', 'mural_referencias_arranjo.voltou_a_mostrar', 'mural_referencias_arranjo.adicionou', 'mural_referencias_arranjo.removeu']);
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
  IF md5(pg_get_functiondef(to_regprocedure('public._auditoria_numjson_ok(text,text)'))) IS DISTINCT FROM 'af1eb24268cb6096a3fa01631495b4fc' THEN
    RAISE EXCEPTION 'mural_auditoria_pos: public._auditoria_numjson_ok(text,text) nao ficou no DEPOIS esperado' USING ERRCODE = 'P0001';
  END IF;
  -- pura e fechada: IMMUTABLE, sem SECURITY DEFINER, search_path fixo; EXECUTE so service_role
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._auditoria_numjson_ok(text,text)') AND NOT p.prosecdef AND p.provolatile = 'i' AND p.proconfig = ARRAY['search_path=public'])
     OR has_function_privilege('anon', 'public._auditoria_numjson_ok(text,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._auditoria_numjson_ok(text,text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public._auditoria_numjson_ok(text,text)', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure('public._auditoria_numjson_ok(text,text)') AND a.grantee = 0) THEN
    RAISE EXCEPTION 'mural_auditoria_pos: public._auditoria_numjson_ok(text,text) fora do padrao (pura, IMMUTABLE, EXECUTE so service_role)' USING ERRCODE = 'P0001';
  END IF;
  -- o que muda e o que nao muda
  IF NOT (public._auditoria_numjson_ok('mural_adesivos', 'x') AND public._auditoria_numjson_ok('mural_adesivos', 'y')
          AND public._auditoria_numjson_ok('mural_adesivos', 'largura') AND public._auditoria_numjson_ok('mural_adesivos', 'altura')
          AND public._auditoria_numjson_ok('mural_referencias_arranjo', 'fotos_na_ordem') AND public._auditoria_numjson_ok('mural_referencias_arranjo', 'escondeu')
          AND public._auditoria_numjson_ok('mural_referencias_arranjo', 'voltou_a_mostrar') AND public._auditoria_numjson_ok('mural_referencias_arranjo', 'adicionou')
          AND public._auditoria_numjson_ok('mural_referencias_arranjo', 'removeu')) THEN
    RAISE EXCEPTION 'mural_auditoria_pos: as 9 chaves do Mural nao passaram a ser permitidas' USING ERRCODE = 'P0001';
  END IF;
  IF public._auditoria_numjson_ok('mural_adesivos', 'rev') OR public._auditoria_numjson_ok('mural_referencias_arranjo', 'ordem')
     OR public._auditoria_numjson_ok('modelos', 'x') OR public._auditoria_numjson_ok('modelos', 'preco_venda') OR public._auditoria_numjson_ok('produtos_acabados', 'insumos_total')
     OR NOT public._auditoria_numjson_ok('modelos', 'peso_kg') THEN
    RAISE EXCEPTION 'mural_auditoria_pos: a lista permitida mudou alem das 9 chaves do Mural' USING ERRCODE = 'P0001';
  END IF;
  -- a Versao do card (rotulo `Versao`): so na tabela `modelos`, so a chave exata; em outra tabela, com outro rotulo ou com dinheiro continua escondida
  IF NOT public._auditoria_numjson_ok('modelos', U&'Vers\00E3o')
     OR public._auditoria_numjson_ok('produtos_acabados', U&'Vers\00E3o') OR public._auditoria_numjson_ok('mural_adesivos', U&'Vers\00E3o') OR public._auditoria_numjson_ok('modelos', U&'Vers\00E3o do preco')
     OR public._auditoria_numjson_ok('modelos', U&'Pre\00E7o') OR public._auditoria_numjson_ok('modelos', 'Custo') THEN
    RAISE EXCEPTION 'mural_auditoria_pos: a Versao do card (so em modelos) nao ficou como esperado' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
