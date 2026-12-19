-- Auditoria global (Deploy B, Task 4, parte 1 de 2): a LEITURA da Auditoria por RPC, com a MASCARA de custo. SO ACRESCENTA: 17 funcoes NOVAS (nenhuma existia), nenhuma tabela
-- mudada, nenhum gatilho. Plano: docs/superpowers/plans/2026-12-18-auditoria-global.md (Task 4; D2, D3, D4, D9; RF-3, RF-4, RF-7) e desenho docs/superpowers/specs/2026-12-18-auditoria-global-design.md.
--   PUBLICAS (EXECUTE authenticated + service_role; DEFINER, search_path=public; sem permissao = 42501 `sem_permissao_ver: auditoria`):
--     auditoria_listar(_filtros jsonb, _cursor jsonb, _limite int)  - os GRUPOS (1 clique do Salvar = salvar_id; sem ele, mesma hora + pessoa + loja), do mais novo ao mais antigo, cursor estavel;
--     auditoria_pessoas(_tenant_id uuid)                            - o filtro "Pessoa" (removidos incluidos; "Sistema" a parte);
--     auditoria_falhas_listar(_limite int, _tenant_id uuid)         - as falhas do registro comum (audit_falhas): SO super admin.
--   Loja: super admin ve tudo (filtro tenant_id opcional); admin da loja e quem so tem "Ver Auditoria" veem SO a propria loja - linha sem loja nunca, filtro tenant_id de outra loja e ignorado.
--   Mascara (fail closed): quem nao e super admin, nem admin da loja, nem enxerga custos (_pode_ver_custos) recebe {"de":null,"para":null,"oculto":true} no lugar do valor de custo/preco
--   (em `dados`, na ficha do excluido, e a descricao/rotulo sem valor em dinheiro); a busca roda no MESMO texto que o perfil recebe (nao e oraculo).
--   AUXILIARES (EXECUTE so service_role): _auditoria_area, _auditoria_campo_sensivel, _auditoria_sem_valor, _auditoria_dados_mascarados, _auditoria_rotulo_ef, _auditoria_descricao_segura,
--     _auditoria_origem_ef, _auditoria_pessoa_nome, _auditoria_chave, _auditoria_verbo_ef, _auditoria_verbo_grupo (puras/IMMUTABLE); _auditoria_where, _auditoria_sql_chaves, _auditoria_sql_linhas
--     (montam o SQL em TEXTO - o teste faz EXPLAIN do mesmo texto que a funcao executa).
--   pg_trgm: CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions (o indice trigram da 660000 usa extensions.gin_trgm_ops).
-- ACCEPTED-MD5 (md5 do pg_get_functiondef; todas NOVAS = ANTES ausente):
--   public._auditoria_area(text)  ANTES (ausente: funcao NOVA)  DEPOIS 8ee7861b2df3a8b3aeadf4355534a1ea
--   public._auditoria_campo_sensivel(text,text)  ANTES (ausente: funcao NOVA)  DEPOIS f354464a997b3d61a91b4ad4b52d4449
--   public._auditoria_sem_valor(text)  ANTES (ausente: funcao NOVA)  DEPOIS 098a59667acf8fedaa82908f99e1f161
--   public._auditoria_dados_mascarados(text,jsonb,integer)  ANTES (ausente: funcao NOVA)  DEPOIS 1b6c20791b51ec77ca9e88414dc88177
--   public._auditoria_rotulo_ef(text,text)  ANTES (ausente: funcao NOVA)  DEPOIS 1b7467e4f96ba1ab45b4db1f10dff00d
--   public._auditoria_descricao_segura(text,text,text,text)  ANTES (ausente: funcao NOVA)  DEPOIS 0f9a0dd8f9d97a4a864678f2b43d8163
--   public._auditoria_origem_ef(text,uuid)  ANTES (ausente: funcao NOVA)  DEPOIS 82c514c73786cc117e91f0d64434e027
--   public._auditoria_pessoa_nome(uuid,text,text,text,text)  ANTES (ausente: funcao NOVA)  DEPOIS b17a9580cfcf02b8d059a731287f92bb
--   public._auditoria_chave(uuid,timestamp with time zone,uuid,text,uuid)  ANTES (ausente: funcao NOVA)  DEPOIS 866f573c94fe1fc939d60366fc0ccd9e
--   public._auditoria_verbo_ef(text,text,text,jsonb)  ANTES (ausente: funcao NOVA)  DEPOIS 8ad42d761e8daf02791b8a3bf6d21506
--   public._auditoria_verbo_grupo(text[])  ANTES (ausente: funcao NOVA)  DEPOIS 0831cf92981523ef65af49c43e82c4e7
--   public._auditoria_where(jsonb,boolean,uuid,boolean)  ANTES (ausente: funcao NOVA)  DEPOIS 7636f2a6203180c4d82d1f7261db3c7a
--   public._auditoria_sql_chaves(text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,integer)  ANTES (ausente: funcao NOVA)  DEPOIS dd18aed86c4ea3ef86645d3a19228e9a
--   public._auditoria_sql_linhas(text,text[],timestamp with time zone,timestamp with time zone,boolean,integer)  ANTES (ausente: funcao NOVA)  DEPOIS 7307e976065fab5f53a30136e3148160
--   public.auditoria_listar(jsonb,jsonb,integer)  ANTES (ausente: funcao NOVA)  DEPOIS b9505e5919b560d1fd48b3ce00a04fc7
--   public.auditoria_pessoas(uuid)  ANTES (ausente: funcao NOVA)  DEPOIS 9684d2518098168ee24ec61eafa6c875
--   public.auditoria_falhas_listar(integer,uuid)  ANTES (ausente: funcao NOVA)  DEPOIS ab5c2139c88b80e1aee8c7a599f2a03d
-- Guarda: a 600000 (_auditoria_pode) e a 610000 (colunas novas de audit_log, audit_falhas, _audit_verbo) existem; PG 16+ (pg_input_is_valid); pg_trgm, se ja instalado, esta no schema `extensions`; cada funcao
-- ou nao existe ou esta no DEPOIS (idempotente; texto desconhecido = P0001 `audg650_texto`, NADA muda). A guarda NAO cita md5 de nenhuma funcao de outra migration.
-- ORDEM: depois da 610000/620000, ANTES da 660000 (indices) e do SITE (banco antes do site). Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- Volta: supabase/rollback/20261231650000_auditoria_leitura_down.sql (apaga as 17 funcoes; a extensao fica).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
  s text;
BEGIN
  IF to_regprocedure('public._auditoria_pode()') IS NULL THEN
    RAISE EXCEPTION 'audg650_dep: aplique a 20261231600000 (_auditoria_pode) antes - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._audit_verbo(text,text,jsonb)') IS NULL OR to_regclass('public.audit_falhas') IS NULL THEN
    RAISE EXCEPTION 'audg650_dep: aplique a 20261231610000 (base da auditoria) antes - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'public.audit_log'::regclass AND a.attnum > 0 AND NOT a.attisdropped
         AND a.attname IN ('verbo', 'modelo_id', 'rotulo', 'origem', 'motivo', 'salvar_id')) <> 6 THEN
    RAISE EXCEPTION 'audg650_dep: audit_log sem as 6 colunas da 610000 - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.is_super_admin()') IS NULL OR to_regprocedure('public.is_tenant_admin()') IS NULL OR to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public._pode_ver_custos()') IS NULL OR to_regclass('public.modelos') IS NULL OR to_regclass('public.modelo_skus') IS NULL OR to_regclass('public.cad') IS NULL
     OR to_regclass('public.controle_qualidade') IS NULL OR to_regclass('public.users') IS NULL OR to_regclass('public.tenants') IS NULL THEN
    RAISE EXCEPTION 'audg650_dep: helpers/tabelas de base ausentes - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF current_setting('server_version_num')::int < 160000 THEN
    RAISE EXCEPTION 'audg650_versao: precisa de PostgreSQL 16+ (pg_input_is_valid) - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  SELECT n.nspname INTO s FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_trgm';
  IF s IS NOT NULL AND s <> 'extensions' THEN
    RAISE EXCEPTION 'audg650_trgm: pg_trgm ja esta instalada no schema % (esperado extensions) - nada foi mudado', s USING ERRCODE = 'P0001';
  END IF;
  IF s IS NULL AND NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
    RAISE EXCEPTION 'audg650_trgm: o schema extensions nao existe - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._auditoria_area(text)', '8ee7861b2df3a8b3aeadf4355534a1ea', '_auditoria_area'),
      ('public._auditoria_campo_sensivel(text,text)', 'f354464a997b3d61a91b4ad4b52d4449', '_auditoria_campo_sensivel'),
      ('public._auditoria_sem_valor(text)', '098a59667acf8fedaa82908f99e1f161', '_auditoria_sem_valor'),
      ('public._auditoria_dados_mascarados(text,jsonb,integer)', '1b6c20791b51ec77ca9e88414dc88177', '_auditoria_dados_mascarados'),
      ('public._auditoria_rotulo_ef(text,text)', '1b7467e4f96ba1ab45b4db1f10dff00d', '_auditoria_rotulo_ef'),
      ('public._auditoria_descricao_segura(text,text,text,text)', '0f9a0dd8f9d97a4a864678f2b43d8163', '_auditoria_descricao_segura'),
      ('public._auditoria_origem_ef(text,uuid)', '82c514c73786cc117e91f0d64434e027', '_auditoria_origem_ef'),
      ('public._auditoria_pessoa_nome(uuid,text,text,text,text)', 'b17a9580cfcf02b8d059a731287f92bb', '_auditoria_pessoa_nome'),
      ('public._auditoria_chave(uuid,timestamp with time zone,uuid,text,uuid)', '866f573c94fe1fc939d60366fc0ccd9e', '_auditoria_chave'),
      ('public._auditoria_verbo_ef(text,text,text,jsonb)', '8ad42d761e8daf02791b8a3bf6d21506', '_auditoria_verbo_ef'),
      ('public._auditoria_verbo_grupo(text[])', '0831cf92981523ef65af49c43e82c4e7', '_auditoria_verbo_grupo'),
      ('public._auditoria_where(jsonb,boolean,uuid,boolean)', '7636f2a6203180c4d82d1f7261db3c7a', '_auditoria_where'),
      ('public._auditoria_sql_chaves(text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,integer)', 'dd18aed86c4ea3ef86645d3a19228e9a', '_auditoria_sql_chaves'),
      ('public._auditoria_sql_linhas(text,text[],timestamp with time zone,timestamp with time zone,boolean,integer)', '7307e976065fab5f53a30136e3148160', '_auditoria_sql_linhas'),
      ('public.auditoria_listar(jsonb,jsonb,integer)', 'b9505e5919b560d1fd48b3ce00a04fc7', 'auditoria_listar'),
      ('public.auditoria_pessoas(uuid)', '9684d2518098168ee24ec61eafa6c875', 'auditoria_pessoas'),
      ('public.auditoria_falhas_listar(integer,uuid)', 'ab5c2139c88b80e1aee8c7a599f2a03d', 'auditoria_falhas_listar')
    ) AS x(sig, depois, nome) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v <> r.depois THEN
        RAISE EXCEPTION 'audg650_texto: % ja existe com texto desconhecido (md5 %) - nada foi mudado', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

-- _auditoria_area
CREATE OR REPLACE FUNCTION public._auditoria_area(_tabela text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Area da tela (filtro "Area") pelo NOME TECNICO da tabela. Pura. Tabela que nao casa com nada cai em 'outros': nunca some.
  -- Espelho TS: a fixture tests/fixtures/audit-campos-sensiveis.ts (AREAS_POR_TABELA) e o anti-drift de audg-leitura.test.ts.
  IF _tabela IS NULL OR btrim(_tabela) = '' THEN
    RETURN 'outros';
  END IF;
  IF _tabela IN ('tenants', 'system_settings') THEN
    RETURN 'sistema';
  END IF;
  IF _tabela IN ('users', 'user_roles', 'user_permissions', 'papeis', 'profiles', 'user_ui_prefs') OR starts_with(_tabela, 'papel_') THEN
    RETURN 'usuarios';
  END IF;
  IF starts_with(_tabela, 'tenant_config') OR starts_with(_tabela, 'markup_') OR _tabela = 'relatorios_salvos' THEN
    RETURN 'configuracoes';
  END IF;
  IF starts_with(_tabela, 'integracao') THEN
    RETURN 'integracao';
  END IF;
  IF starts_with(_tabela, 'ocs_') OR starts_with(_tabela, 'oc_') THEN
    RETURN 'compras';
  END IF;
  IF starts_with(_tabela, 'parcelas') THEN
    RETURN 'financeiro';
  END IF;
  IF _tabela IN ('controle_qualidade', 'lancamentos') OR starts_with(_tabela, 'cq_') OR starts_with(_tabela, 'direcionamento') OR starts_with(_tabela, 'loja_direcionamento') THEN
    RETURN 'cq_expedicao';
  END IF;
  IF starts_with(_tabela, 'producao_') THEN
    RETURN 'pcp_servicos';
  END IF;
  IF _tabela = 'cad' OR starts_with(_tabela, 'cad_') THEN
    RETURN 'explosao';
  END IF;
  IF starts_with(_tabela, 'estoque_') OR starts_with(_tabela, 'ordens_saida') OR starts_with(_tabela, 'rolos') OR starts_with(_tabela, 'armario')
     OR _tabela IN ('enderecamento_tecido', 'destinos_saida') THEN
    RETURN 'estoque';
  END IF;
  IF _tabela IN ('modelos', 'colecoes', 'produtos_acabados', 'produtos_importados') OR starts_with(_tabela, 'modelo_') OR starts_with(_tabela, 'plan_tecido')
     OR starts_with(_tabela, 'colecao_') OR starts_with(_tabela, 'otb_') OR starts_with(_tabela, 'mix_') OR starts_with(_tabela, 'produto_acabado')
     OR starts_with(_tabela, 'produto_importado') THEN
    RETURN 'planejamento';
  END IF;
  IF _tabela IN ('artigos', 'aviamentos', 'etiquetas', 'colaboradores', 'empresas', 'representantes', 'cores', 'cores_apelido', 'linhas', 'grupos', 'grupos_produto', 'tamanhos_grade',
                 'lojas_direcionamento', 'lancamento_opcoes', 'unidades', 'meses', 'anos', 'servicos', 'intervalos_largura')
     OR starts_with(_tabela, 'artigo') OR starts_with(_tabela, 'variantes_') OR starts_with(_tabela, 'aviamento') OR starts_with(_tabela, 'etiqueta')
     OR starts_with(_tabela, 'categorias_') OR starts_with(_tabela, 'subcategorias') OR starts_with(_tabela, 'materiais_') OR starts_with(_tabela, 'colaborador')
     OR starts_with(_tabela, 'empresa_') OR starts_with(_tabela, 'tipos_') OR starts_with(_tabela, 'servicos') THEN
    RETURN 'cadastros';
  END IF;
  RETURN 'outros';
END
$function$;

-- _auditoria_campo_sensivel
CREATE OR REPLACE FUNCTION public._auditoria_campo_sensivel(_tabela text, _campo text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_c text;
  v_n text;
  v_suf text;
BEGIN
  -- Mascara de custo (D4), FAIL CLOSED: true = o VALOR deste campo some para quem nao ve custo (o nome do campo e o verbo ficam).
  -- _campo e a CHAVE do de->para do registro: nome de coluna (linhas de gatilho) OU rotulo em texto (linhas de secao: 'Tecido 1 - perda (%)',
  -- '<servico>: aprovado', '<insumo> - a enviar'; separadores: middle dot, travessao, dois-pontos). Pura: so olha os argumentos.
  -- Tabelas de DINHEIRO (parcelas, parcelas_servico, modelo_servico_mo, producao_terceirizados e todo ocs_*): LISTA FECHADA - so e seguro o que esta na lista
  -- (coluna sem valor ou final de rotulo sem valor); coluna nova ou rotulo desconhecido = sensivel. As demais tabelas: palavra de dinheiro no nome = sensivel,
  -- menos as datas/nomes de fechamento. Chave vazia = sensivel.
  IF _tabela IS NULL OR _campo IS NULL OR btrim(_campo) = '' THEN
    RETURN true;
  END IF;
  v_c := lower(translate(btrim(_campo), U&'\00C1\00C0\00C2\00C3\00C4\00C9\00C8\00CA\00CB\00CD\00CC\00CE\00CF\00D3\00D2\00D4\00D5\00D6\00DA\00D9\00DB\00DC\00C7\00E1\00E0\00E2\00E3\00E4\00E9\00E8\00EA\00EB\00ED\00EC\00EE\00EF\00F3\00F2\00F4\00F5\00F6\00FA\00F9\00FB\00FC\00E7', 'AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc'));
  v_n := replace(replace(v_c, chr(183), '|'), chr(8212), '|');
  v_suf := v_n;
  IF position('|' IN v_n) > 0 THEN
    v_suf := btrim((regexp_match(v_n, '\|([^|]*)$'))[1]);
  ELSIF position(': ' IN v_n) > 0 THEN
    v_suf := btrim((regexp_match(v_n, ':\s([^:]*)$'))[1]);
  END IF;
  IF _tabela IN ('parcelas', 'parcelas_servico', 'modelo_servico_mo', 'producao_terceirizados') OR starts_with(_tabela, 'ocs_') THEN
    RETURN NOT (v_c = ANY (ARRAY['id', 'tenant_id', 'created_at', 'updated_at', 'rev', 'tipo_oc', 'oc_tecido_id', 'oc_aviamento_id', 'oc_etiqueta_id', 'oc_p_acabado_id', 'oc_importado_id', 'oc_id', 'producao_terceirizado_id', 'empresa_id', 'representante_id', 'numero_parcela', 'dias_offset', 'data_vencimento', 'data_pagamento', 'comprovante_url', 'vencimento_manual', 'status', 'numero_pedido', 'numero', 'responsavel_id', 'responsavel_nome', 'data_pedido', 'data_prevista_entrega', 'data_prevista', 'data_entrega', 'data_nota_entrada', 'prazo_pagamento', 'quantidade_prazos', 'modelo_sugerido_url', 'observacoes_entrega', 'observacoes_defeitos', 'anexo_pedido_url', 'anexo_nf_url', 'nf_url', 'etiqueta_lavagem_urls', 'etiqueta_lavagem_url_1', 'etiqueta_lavagem_url_2', 'is_rolo', 'rolo_codigo', 'rolo_origem_item_id', 'rolo_rua', 'rolo_prateleira', 'recebimento_responsavel_id', 'recebimento_responsavel_nome', 'responsavel_recebimento_id', 'entrada', 'entrada_colecao_id', 'entrada_colecao', 'entrada_subcolecao', 'entrada_mes', 'entrada_ano', 'produto_acabado_id', 'produto_importado_id', 'nome_produto', 'grupo_id', 'categoria_id', 'subcategoria1_id', 'subcategoria2_id', 'ref_fornecedor', 'composicao', 'grade_proporcao', 'grade_detalhe', 'variantes', 'qtd_total', 'nota_fiscal', 'devolucao', 'revisao', 'ordem', 'rotulo', 'base', 'percentual', 'parcelas_entrega', 'artigo_id', 'artigo_numero', 'variante_tecido_id', 'quantidade_pedida', 'quantidade_recebida', 'cancelado', 'rendimento', 'estoque_zerado', 'cq_observacao', 'cq_ok', 'cq_alertar_estilo', 'cq_estilo_ok', 'cq_pendente_troca', 'cq_alerta_status', 'substitui_item_id', 'rolos_planejados', 'aviamento_id', 'variante_aviamento_id', 'etiqueta_id', 'variante_etiqueta_id', 'cad_id', 'categoria_terceirizado_id', 'ativo', 'quantidade_enviada', 'quantidade_defeito', 'data_enviado', 'data_entregue', 'observacao', 'aviamentos_enviados', 'interno', 'colaborador_id', 'tecidos_enviados', 'numero_parcelas', 'aprovado', 'detalhado', 'pt_data_saida', 'pt_data_entrada', 'pt_aprovacao', 'peca_foto', 'peca_foto_data', 'peca_foto_previsao', 'mo_linha_id', 'modelo_id', 'motivo_reprovacao', 'observacoes']) OR v_suf = ANY (ARRAY['aprovado', 'reprovado', 'pendente', 'motivo', 'servico', 'quantidade', 'quantidade pedida', 'quantidade recebida', 'cancelado', 'artigo', 'variante', 'cor', 'status']));
  END IF;
  IF v_c = ANY (ARRAY['custo_fechado_em', 'custo_fechado_por_nome', 'preco_varejo_fechado_em', 'preco_varejo_fechado_por_nome', 'preco_atacado_fechado_em', 'preco_atacado_fechado_por_nome', 'custo_terceirizados_aprovado']) THEN
    RETURN false;
  END IF;
  RETURN v_n ~ '(preco|custo|valor|markup|desconto|multa|frete|moeda|cotacao|cambio|taxa|transporte|orcamento|margem|landed|tarifa|imposto|comissao|poder_venda|poder de venda|mao_de_obra|mao de obra|mao_obra|salario|lucro|faturamento)';
END
$function$;

-- _auditoria_sem_valor
CREATE OR REPLACE FUNCTION public._auditoria_sem_valor(_t text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Tira de um TEXTO LIVRE (rotulo, descricao) os valores em dinheiro: simbolo de moeda + numero, palavra de dinheiro + numero, numero + palavra de moeda.
  -- Numero solto dentro de nome ('Crinol 1,40m', '00001654/18.08') NAO e tocado. Pura.
  IF _t IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN regexp_replace(regexp_replace(regexp_replace(_t,
    '(R\$|US\$|U\$|' || chr(8364) || '|\$)\s*-?\d[0-9.,]*', '[valor oculto]', 'gi'),
    '\m(pre[c' || chr(231) || chr(199) || ']o|custo|valor|markup|desconto|multa|frete|margem|moeda)s?\M\s*(de|do|da|para|em|:|=)?\s*-?\d[0-9.,]*', '[valor oculto]', 'gi'),
    '-?\d[0-9.,]*\s*(reais|real|dolares|dolar|usd|brl|eur|euros)\M', '[valor oculto]', 'gi');
END
$function$;

-- _auditoria_dados_mascarados
CREATE OR REPLACE FUNCTION public._auditoria_dados_mascarados(_tabela text, _dados jsonb, _nivel integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_out jsonb := '{}'::jsonb;
  v_k text;
  v_v jsonb;
  v_x jsonb;
BEGIN
  -- Esconde os VALORES sensiveis do de->para (e da ficha do excluido: mesmo formato). A chave fica; o valor vira {"de":null,"para":null,"oculto":true}.
  -- Objetos e listas aninhados passam pelo mesmo crivo (o par {"de":..,"para":..} nao e chave de negocio). Forma desconhecida = some (fail closed). Pura.
  IF _dados IS NULL THEN
    RETURN NULL;
  END IF;
  IF _nivel >= 6 THEN
    RETURN '{"de":null,"para":null,"oculto":true}'::jsonb;
  END IF;
  IF jsonb_typeof(_dados) = 'array' THEN
    SELECT coalesce(jsonb_agg(CASE WHEN jsonb_typeof(e.v) IN ('object', 'array') THEN public._auditoria_dados_mascarados(_tabela, e.v, _nivel + 1) ELSE e.v END ORDER BY e.o), '[]'::jsonb)
      INTO v_out
      FROM jsonb_array_elements(_dados) WITH ORDINALITY AS e(v, o);
    RETURN v_out;
  END IF;
  IF jsonb_typeof(_dados) <> 'object' THEN
    RETURN '{"de":null,"para":null,"oculto":true}'::jsonb;
  END IF;
  FOR v_k, v_v IN SELECT j.key, j.value FROM jsonb_each(_dados) AS j LOOP
    IF public._auditoria_campo_sensivel(_tabela, v_k) THEN
      v_out := v_out || jsonb_build_object(v_k, '{"de":null,"para":null,"oculto":true}'::jsonb);
    ELSIF jsonb_typeof(v_v) = 'object' THEN
      IF v_v <> '{}'::jsonb AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys(v_v) AS k WHERE k NOT IN ('de', 'para')) THEN
        v_x := '{}'::jsonb;
        IF v_v ? 'de' THEN
          v_x := v_x || jsonb_build_object('de', CASE WHEN jsonb_typeof(v_v -> 'de') IN ('object', 'array') THEN public._auditoria_dados_mascarados(_tabela, v_v -> 'de', _nivel + 1) ELSE v_v -> 'de' END);
        END IF;
        IF v_v ? 'para' THEN
          v_x := v_x || jsonb_build_object('para', CASE WHEN jsonb_typeof(v_v -> 'para') IN ('object', 'array') THEN public._auditoria_dados_mascarados(_tabela, v_v -> 'para', _nivel + 1) ELSE v_v -> 'para' END);
        END IF;
        v_out := v_out || jsonb_build_object(v_k, v_x);
      ELSE
        v_out := v_out || jsonb_build_object(v_k, public._auditoria_dados_mascarados(_tabela, v_v, _nivel + 1));
      END IF;
    ELSIF jsonb_typeof(v_v) = 'array' THEN
      v_out := v_out || jsonb_build_object(v_k, public._auditoria_dados_mascarados(_tabela, v_v, _nivel + 1));
    ELSE
      v_out := v_out || jsonb_build_object(v_k, v_v);
    END IF;
  END LOOP;
  RETURN v_out;
END
$function$;

-- _auditoria_rotulo_ef
CREATE OR REPLACE FUNCTION public._auditoria_rotulo_ef(_rotulo text, _descricao text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Rotulo da linha: a coluna, senao o que vem entre aspas na descricao (linhas antigas: 'Editou Modelo "Vestido X"'). Pura.
  RETURN coalesce(nullif(btrim(_rotulo), ''), (regexp_match(_descricao, '"([^"]*)"'))[1]);
END
$function$;

-- _auditoria_descricao_segura
CREATE OR REPLACE FUNCTION public._auditoria_descricao_segura(_acao text, _entidade text, _rotulo text, _descricao text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pref text;
  v_rot text;
BEGIN
  -- Descricao que quem NAO ve custo recebe: REMONTADA de acao + entidade + rotulo (sem valor), nunca o texto gravado (a _audit_acao aceita texto livre).
  -- Unica excecao: o texto do sistema 'regerar_skus_loja' (so conta). Pura.
  IF _acao = 'regerar_skus_loja' THEN
    RETURN public._auditoria_sem_valor(_descricao);
  END IF;
  v_pref := CASE _acao WHEN 'criar' THEN 'Criou ' WHEN 'editar' THEN 'Editou ' WHEN 'excluir' THEN 'Excluiu ' WHEN 'salvar' THEN 'Salvou ' ELSE '' END;
  v_rot := public._auditoria_sem_valor(_rotulo);
  RETURN v_pref || coalesce(nullif(btrim(_entidade), ''), 'Registro') || CASE WHEN coalesce(v_rot, '') <> '' THEN ' "' || v_rot || '"' ELSE '' END;
END
$function$;

-- _auditoria_origem_ef
CREATE OR REPLACE FUNCTION public._auditoria_origem_ef(_origem text, _user_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Origem da linha: a coluna; linha antiga (nula) = 'sistema' se nao tem pessoa, senao 'pessoa'. A MESMA regra na saida e nos filtros. Pura.
  RETURN coalesce(_origem, CASE WHEN _user_id IS NULL THEN 'sistema' ELSE 'pessoa' END);
END
$function$;

-- _auditoria_pessoa_nome
CREATE OR REPLACE FUNCTION public._auditoria_pessoa_nome(_user_id uuid, _user_nome text, _origem text, _motivo text, _nome_atual text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- O texto da pessoa (igual para linha antiga e nova; user_id nunca e inventado): origem 'sistema' = 'Sistema (<motivo>)' (sem motivo: nao identificado);
  -- pessoa = o nome gravado na linha, senao o nome atual do cadastro, senao 'Sistema (nao identificado)'. Pura.
  IF public._auditoria_origem_ef(_origem, _user_id) = 'sistema' THEN
    RETURN 'Sistema (' || coalesce(nullif(btrim(_motivo), ''), 'n' || chr(227) || 'o identificado') || ')';
  END IF;
  RETURN coalesce(nullif(btrim(_user_nome), ''), nullif(btrim(_nome_atual), ''), 'Sistema (n' || chr(227) || 'o identificado)');
END
$function$;

-- _auditoria_chave
CREATE OR REPLACE FUNCTION public._auditoria_chave(_salvar_id uuid, _created_at timestamp with time zone, _user_id uuid, _motivo text, _tenant_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- A chave do GRUPO: 's:<salvar_id>' (1 clique do Salvar, pode atravessar transacoes); sem salvar_id, 't:<hora em UTC com microssegundos>|<pessoa>|<loja>'
  -- (a hora de um gravacao e a da transacao: todas as linhas dela tem a mesma). Texto estavel e comparavel (ordenar COLLATE "C"). Pura.
  IF _salvar_id IS NOT NULL THEN
    RETURN 's:' || _salvar_id::text;
  END IF;
  RETURN 't:' || to_char(_created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || coalesce(_user_id::text, 'sistema:' || coalesce(_motivo, '-')) || '|' || coalesce(_tenant_id::text, '-');
END
$function$;

-- _auditoria_verbo_ef
CREATE OR REPLACE FUNCTION public._auditoria_verbo_ef(_verbo text, _acao text, _tabela text, _dados jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v text;
BEGIN
  -- O verbo da linha: a coluna; linha antiga (nula) = a regra unica _audit_verbo(tabela, acao, dados); registro de SECAO antigo (acao editar nas tabelas de secao) = 'salvou';
  -- acao fora do vocabulario (regerar_skus_loja, confirmar_sobra, resetar...) = 'editou' (o vocabulario e fechado: nao ganha um 33o verbo). A MESMA regra na saida e no filtro. Pura.
  IF _verbo IS NOT NULL THEN
    RETURN _verbo;
  END IF;
  IF _acao = 'editar' AND _tabela IN ('modelo_tecidos', 'modelo_aviamentos', 'modelo_etiquetas', 'modelo_grades', 'modelo_servico_mo') THEN
    RETURN 'salvou';
  END IF;
  v := public._audit_verbo(_tabela, _acao, _dados);
  IF v IS NOT NULL THEN
    RETURN v;
  END IF;
  RETURN 'editou';
END
$function$;

-- _auditoria_verbo_grupo
CREATE OR REPLACE FUNCTION public._auditoria_verbo_grupo(_verbos text[])
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v text;
  v_dist text[];
BEGIN
  -- O verbo do GRUPO: o mais ESPECIFICO que aparece nas linhas (ordem de prioridade abaixo); sem especifico, o unico verbo se for um so; senao 'salvou'. Pura.
  IF _verbos IS NULL OR cardinality(_verbos) = 0 THEN
    RETURN 'editou';
  END IF;
  FOREACH v IN ARRAY ARRAY['fechou_custo', 'reabriu_custo', 'fechou_preco_varejo', 'reabriu_preco_varejo', 'fechou_preco_atacado', 'reabriu_preco_atacado', 'fechou_lacrado', 'reabriu_lacrado', 'lancou', 'desfez_lancamento', 'enviou_explosao', 'voltou_desenvolvimento', 'enviou_pcp', 'reverteu_corte', 'pagou', 'desfez_pagamento', 'recebeu', 'desmarcou_recebimento', 'confirmou_cq', 'desmarcou_cq', 'confirmou_direcionamento', 'confirmou_otb', 'aprovou', 'reprovou', 'cancelou', 'verificou', 'baixou_os', 'mudou_etapa'] LOOP
    IF v = ANY (_verbos) THEN
      RETURN v;
    END IF;
  END LOOP;
  SELECT array_agg(DISTINCT x) INTO v_dist FROM unnest(_verbos) AS x;
  IF cardinality(v_dist) = 1 THEN
    RETURN v_dist[1];
  END IF;
  RETURN 'salvou';
END
$function$;

-- _auditoria_where
CREATE OR REPLACE FUNCTION public._auditoria_where(_f jsonb, _super boolean, _tenant uuid, _mask boolean)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_w text[] := ARRAY[]::text[];
  v_x text;
  v_u text;
  v_vs text[];
  v_as text[];
  v_tid uuid;
  v_bus text;
  v_pat text;
  v_txt text;
  v_p text;
  v_mids uuid[];
  v_rids uuid[];
  v_tids uuid[];
BEGIN
  -- Monta (em TEXTO, com os valores ja literais) o WHERE das linhas visiveis de auditoria para este perfil. Quem nao e super admin ENXERGA SO a propria loja
  -- (a.tenant_id = a sua; linha sem loja nunca; o filtro tenant_id e ignorado). Filtro invalido = P0001 auditoria_filtro_invalido: <campo>. Nunca monta SQL com texto cru:
  -- tudo passa por format(%L) ou por validacao de tipo/vocabulario.
  IF jsonb_typeof(_f) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'auditoria_filtro_invalido: filtros' USING ERRCODE = 'P0001';
  END IF;
  -- sem loja ativa (loja nula ou o uuid nulo do helper): quem NAO e super admin nao enxerga NADA (falha fechado; a regra decide por "e super admin", nunca por "a loja veio nula")
  IF NOT coalesce(_super, false) AND (_tenant IS NULL OR _tenant = '00000000-0000-0000-0000-000000000000'::uuid) THEN
    RETURN 'false';
  END IF;
  -- loja
  IF NOT coalesce(_super, false) THEN
    v_w := v_w || format('a.tenant_id = %L::uuid', _tenant);
  ELSE
    v_x := nullif(btrim(_f ->> 'tenant_id'), '');
    IF v_x IS NOT NULL THEN
      IF NOT pg_input_is_valid(v_x, 'uuid') THEN
        RAISE EXCEPTION 'auditoria_filtro_invalido: tenant_id' USING ERRCODE = 'P0001';
      END IF;
      v_tid := v_x::uuid;
      v_w := v_w || format('a.tenant_id = %L::uuid', v_tid);
    END IF;
  END IF;
  -- pessoa
  v_u := nullif(btrim(_f ->> 'user_id'), '');
  IF v_u IS NOT NULL THEN
    IF lower(v_u) = 'sistema' THEN
      v_w := v_w || ('public._auditoria_origem_ef(a.origem, a.user_id) = ''sistema'''::text);
    ELSIF pg_input_is_valid(v_u, 'uuid') THEN
      v_w := v_w || format('a.user_id = %L::uuid', v_u);
    ELSE
      RAISE EXCEPTION 'auditoria_filtro_invalido: user_id' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- automaticos: escondidos por padrao (a pessoa 'sistema' pedida pelo nome os mostra). Esconde SO o que se sabe automatico ('sistema'): origem desconhecida nunca some da lista
  v_x := lower(coalesce(_f ->> 'mostrar_sistema', 'false'));
  IF v_x NOT IN ('true', 'false') THEN
    RAISE EXCEPTION 'auditoria_filtro_invalido: mostrar_sistema' USING ERRCODE = 'P0001';
  END IF;
  IF v_x = 'false' AND lower(coalesce(v_u, '')) <> 'sistema' THEN
    v_w := v_w || ('public._auditoria_origem_ef(a.origem, a.user_id) <> ''sistema'''::text);
  END IF;
  -- periodo ([de, ate): de inclusive, ate exclusivo; mande com o fuso, ex. 2026-12-19T00:00:00-03:00)
  v_x := nullif(btrim(_f ->> 'de'), '');
  IF v_x IS NOT NULL THEN
    IF NOT pg_input_is_valid(v_x, 'timestamptz') THEN
      RAISE EXCEPTION 'auditoria_filtro_invalido: de' USING ERRCODE = 'P0001';
    END IF;
    v_w := v_w || format('a.created_at >= %L::timestamptz', v_x);
  END IF;
  v_x := nullif(btrim(_f ->> 'ate'), '');
  IF v_x IS NOT NULL THEN
    IF NOT pg_input_is_valid(v_x, 'timestamptz') THEN
      RAISE EXCEPTION 'auditoria_filtro_invalido: ate' USING ERRCODE = 'P0001';
    END IF;
    v_w := v_w || format('a.created_at < %L::timestamptz', v_x);
  END IF;
  -- verbos
  IF _f ? 'verbos' AND jsonb_typeof(_f -> 'verbos') IS DISTINCT FROM 'null' THEN
    IF jsonb_typeof(_f -> 'verbos') <> 'array' THEN
      RAISE EXCEPTION 'auditoria_filtro_invalido: verbos' USING ERRCODE = 'P0001';
    END IF;
    SELECT array_agg(x) INTO v_vs FROM jsonb_array_elements_text(_f -> 'verbos') AS x;
    IF v_vs IS NOT NULL THEN
      IF EXISTS (SELECT 1 FROM unnest(v_vs) AS x WHERE x <> ALL (ARRAY['criou', 'editou', 'excluiu', 'salvou', 'enviou_explosao', 'voltou_desenvolvimento', 'enviou_pcp', 'reverteu_corte', 'lancou', 'desfez_lancamento', 'fechou_custo', 'reabriu_custo', 'fechou_preco_varejo', 'reabriu_preco_varejo', 'fechou_preco_atacado', 'reabriu_preco_atacado', 'fechou_lacrado', 'reabriu_lacrado', 'mudou_etapa', 'aprovou', 'reprovou', 'recebeu', 'cancelou', 'desmarcou_recebimento', 'pagou', 'desfez_pagamento', 'confirmou_cq', 'desmarcou_cq', 'confirmou_direcionamento', 'confirmou_otb', 'verificou', 'baixou_os'])) THEN
        RAISE EXCEPTION 'auditoria_filtro_invalido: verbos' USING ERRCODE = 'P0001';
      END IF;
      v_w := v_w || format('public._auditoria_verbo_ef(a.verbo, a.acao, a.tabela, a.dados) = ANY (%L::text[])', v_vs);
    END IF;
  END IF;
  -- areas
  IF _f ? 'areas' AND jsonb_typeof(_f -> 'areas') IS DISTINCT FROM 'null' THEN
    IF jsonb_typeof(_f -> 'areas') <> 'array' THEN
      RAISE EXCEPTION 'auditoria_filtro_invalido: areas' USING ERRCODE = 'P0001';
    END IF;
    SELECT array_agg(x) INTO v_as FROM jsonb_array_elements_text(_f -> 'areas') AS x;
    IF v_as IS NOT NULL THEN
      IF EXISTS (SELECT 1 FROM unnest(v_as) AS x WHERE x <> ALL (ARRAY['planejamento', 'explosao', 'pcp_servicos', 'cq_expedicao', 'estoque', 'compras', 'financeiro', 'cadastros', 'usuarios', 'configuracoes', 'integracao', 'sistema', 'outros'])) THEN
        RAISE EXCEPTION 'auditoria_filtro_invalido: areas' USING ERRCODE = 'P0001';
      END IF;
      v_w := v_w || format('public._auditoria_area(a.tabela) = ANY (%L::text[])', v_as);
    END IF;
  END IF;
  -- busca (lupa): o texto do rotulo/descricao OU tudo o que e do produto achado (por modelo_id; linha antiga sem modelo_id, pelo registro do card, do CAD e do CQ)
  v_bus := nullif(btrim(_f ->> 'busca'), '');
  IF v_bus IS NOT NULL THEN
    IF char_length(v_bus) < 3 THEN
      RAISE EXCEPTION 'auditoria_busca_curta: minimo de 3 caracteres' USING ERRCODE = 'P0001';
    END IF;
    v_pat := '%' || replace(replace(replace(v_bus, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    SELECT array_agg(m.id) INTO v_mids FROM (
      SELECT mo.id
        FROM public.modelos mo
       WHERE (_super OR mo.tenant_id = _tenant)
         AND (v_tid IS NULL OR mo.tenant_id = v_tid)
         AND (mo.ref ILIKE v_pat OR mo.ref_auto ILIKE v_pat OR mo.nome ILIKE v_pat
              OR EXISTS (SELECT 1 FROM public.modelo_skus s WHERE s.modelo_id = mo.id AND s.sku ILIKE v_pat))
       ORDER BY (lower(coalesce(mo.ref, '')) = lower(v_bus)) DESC, mo.id
       LIMIT 200) AS m;
    v_txt := format('(coalesce(a.rotulo, '''') || chr(31) || coalesce(a.descricao, '''')) ILIKE %L', v_pat);
    IF _mask THEN
      v_txt := v_txt || format(' AND (coalesce(public._auditoria_sem_valor(public._auditoria_rotulo_ef(a.rotulo, a.descricao)), '''') || chr(31) || coalesce(public._auditoria_descricao_segura(a.acao, a.entidade, public._auditoria_rotulo_ef(a.rotulo, a.descricao), a.descricao), '''')) ILIKE %L', v_pat);
    END IF;
    v_p := '(' || v_txt || ')';
    IF v_mids IS NOT NULL THEN
      SELECT array_agg(DISTINCT mo.tenant_id) INTO v_tids FROM public.modelos mo WHERE mo.id = ANY (v_mids);
      SELECT array_agg(r.id) INTO v_rids FROM (
        SELECT unnest(v_mids) AS id
        UNION
        SELECT c.id FROM public.cad c WHERE c.modelo_id = ANY (v_mids)
        UNION
        SELECT q.id FROM public.controle_qualidade q JOIN public.cad c2 ON c2.id = q.cad_id WHERE c2.modelo_id = ANY (v_mids)) AS r;
      v_p := v_p || format(' OR (a.tenant_id = ANY (%L::uuid[]) AND a.modelo_id = ANY (%L::uuid[])) OR a.registro_id = ANY (%L::uuid[])', v_tids, v_mids, v_rids);
    END IF;
    v_w := v_w || ('(' || v_p || ')');
  END IF;
  IF cardinality(v_w) = 0 THEN
    RETURN 'true';
  END IF;
  RETURN array_to_string(v_w, ' AND ');
END
$function$;

-- _auditoria_sql_chaves
CREATE OR REPLACE FUNCTION public._auditoria_sql_chaves(_where text, _lo timestamp with time zone, _hi timestamp with time zone, _cq timestamp with time zone, _cc text, _n integer)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_w text := _where;
  v_h text := '';
BEGIN
  -- FASE 1 da pagina: as chaves dos grupos (hora = a MAIOR hora das linhas), do mais novo ao mais antigo; desempate pela chave em ordem "C". Janela de tempo [_lo, _hi]
  -- (nula = sem limite) para o indice de data; _cq/_cc = o cursor (o grupo seguinte e o que vem DEPOIS dele). Devolve o TEXTO do SELECT.
  IF _lo IS NOT NULL AND _lo > '-infinity'::timestamptz THEN
    v_w := v_w || format(' AND a.created_at >= %L::timestamptz', _lo);
  END IF;
  IF _hi IS NOT NULL AND _hi < 'infinity'::timestamptz THEN
    v_w := v_w || format(' AND a.created_at <= %L::timestamptz', _hi);
  END IF;
  IF _cq IS NOT NULL THEN
    v_h := format(' HAVING (max(s.created_at), s.chave COLLATE "C") < (%L::timestamptz, %L::text COLLATE "C")', _cq, _cc);
  END IF;
  RETURN format('SELECT s.chave, max(s.created_at) AS quando, count(*) AS qtd FROM (SELECT a.created_at, public._auditoria_chave(a.salvar_id, a.created_at, a.user_id, a.motivo, a.tenant_id) AS chave FROM public.audit_log a WHERE %s) AS s GROUP BY s.chave%s ORDER BY max(s.created_at) DESC, s.chave COLLATE "C" DESC LIMIT %s',
    v_w, v_h, _n);
END
$function$;

-- _auditoria_sql_linhas
CREATE OR REPLACE FUNCTION public._auditoria_sql_linhas(_where text, _chaves text[], _lo timestamp with time zone, _hi timestamp with time zone, _mask boolean, _cap integer)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_w text := _where;
  v_fmt constant text := 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';
BEGIN
  -- FASE 2 da pagina: as linhas dos grupos escolhidos, ja montadas em jsonb (1 objeto por grupo). A mascara de custo vale aqui (dados, ficha do excluido, descricao,
  -- rotulo); so as primeiras _cap linhas de cada grupo vao na lista (qtd e a conta real). Devolve o TEXTO do SELECT (uma coluna jsonb).
  IF _lo IS NOT NULL AND _lo > '-infinity'::timestamptz THEN
    v_w := v_w || format(' AND a.created_at >= %L::timestamptz', _lo);
  END IF;
  IF _hi IS NOT NULL AND _hi < 'infinity'::timestamptz THEN
    v_w := v_w || format(' AND a.created_at <= %L::timestamptz', _hi);
  END IF;
  RETURN format($q$
WITH r AS (
  SELECT a.id, a.created_at, a.acao, a.entidade, a.tabela, a.registro_id, a.tenant_id, a.user_id, a.motivo, a.dados, a.descricao,
         public._auditoria_chave(a.salvar_id, a.created_at, a.user_id, a.motivo, a.tenant_id) AS chave,
         public._auditoria_verbo_ef(a.verbo, a.acao, a.tabela, a.dados) AS verbo_ef,
         public._auditoria_area(a.tabela) AS area,
         public._auditoria_origem_ef(a.origem, a.user_id) AS origem_ef,
         coalesce(a.modelo_id, CASE WHEN a.tabela = 'modelos' THEN a.registro_id END) AS modelo_ef,
         public._auditoria_rotulo_ef(a.rotulo, a.descricao) AS rotulo_ef,
         public._auditoria_pessoa_nome(a.user_id, a.user_nome, a.origem, a.motivo, u.nome) AS pessoa_nome,
         (a.user_id IS NOT NULL AND u.id IS NULL) AS removida
    FROM public.audit_log a
    LEFT JOIN public.users u ON u.id = a.user_id
   WHERE %1$s
),
r2 AS (
  SELECT r.*,
         row_number() OVER (PARTITION BY r.chave ORDER BY r.created_at DESC, r.id) AS rn,
         count(*) OVER (PARTITION BY r.chave) AS cnt,
         public._auditoria_verbo_grupo(array_agg(r.verbo_ef) OVER (PARTITION BY r.chave)) AS verbo_grupo
    FROM r
   WHERE r.chave = ANY (%2$L::text[])
),
r3 AS (
  SELECT r2.*,
         CASE WHEN r2.rn > %4$s THEN NULL WHEN %3$L::boolean THEN public._auditoria_sem_valor(r2.rotulo_ef) ELSE r2.rotulo_ef END AS rotulo_out,
         CASE WHEN r2.rn > %4$s THEN NULL WHEN %3$L::boolean THEN public._auditoria_dados_mascarados(r2.tabela, r2.dados) ELSE r2.dados END AS dados_out,
         CASE WHEN r2.rn > %4$s THEN NULL WHEN %3$L::boolean THEN public._auditoria_descricao_segura(r2.acao, r2.entidade, r2.rotulo_ef, r2.descricao) ELSE r2.descricao END AS desc_out
    FROM r2
)
SELECT coalesce(jsonb_agg(g.j ORDER BY g.quando DESC, g.chave COLLATE "C" DESC), '[]'::jsonb)
  FROM (
    SELECT x.chave, max(x.created_at) AS quando,
           jsonb_build_object(
             'chave', x.chave,
             'quando', to_char(max(x.created_at) AT TIME ZONE 'UTC', %5$L),
             'pessoa', jsonb_build_object('user_id', (array_agg(x.user_id ORDER BY x.created_at DESC, x.id))[1], 'nome', (array_agg(x.pessoa_nome ORDER BY x.created_at DESC, x.id))[1], 'removida', (array_agg(x.removida ORDER BY x.created_at DESC, x.id))[1]),
             'origem', (array_agg(x.origem_ef ORDER BY x.created_at DESC, x.id))[1],
             'motivo', (array_agg(x.motivo ORDER BY x.created_at DESC, x.id))[1],
             'verbo', max(x.verbo_grupo),
             'area', (array_agg(x.area ORDER BY (x.verbo_ef = x.verbo_grupo) DESC, x.created_at DESC, x.id))[1],
             'rotulo', (array_agg(x.rotulo_out ORDER BY x.created_at DESC, x.id) FILTER (WHERE x.rotulo_out IS NOT NULL))[1],
             'modelo_id', CASE WHEN count(DISTINCT x.modelo_ef) = 1 THEN (array_agg(x.modelo_ef) FILTER (WHERE x.modelo_ef IS NOT NULL))[1] END,
             'tenant_id', (array_agg(x.tenant_id ORDER BY x.created_at DESC, x.id))[1],
             'loja_nome', (array_agg(t.nome ORDER BY x.created_at DESC, x.id))[1],
             'qtd', max(x.cnt),
             'linhas_truncadas', max(x.cnt) > %4$s,
             'linhas', coalesce(jsonb_agg(jsonb_build_object(
                 'id', x.id, 'quando', to_char(x.created_at AT TIME ZONE 'UTC', %5$L), 'acao', x.acao, 'entidade', x.entidade, 'tabela', x.tabela, 'registro_id', x.registro_id,
                 'descricao', x.desc_out, 'dados', x.dados_out, 'verbo', x.verbo_ef, 'area', x.area, 'rotulo', x.rotulo_out, 'modelo_id', x.modelo_ef, 'origem', x.origem_ef,
                 'motivo', x.motivo, 'user_id', x.user_id, 'user_nome', x.pessoa_nome, 'tenant_id', x.tenant_id,
                 'oculto', (%3$L::boolean AND (x.dados_out IS DISTINCT FROM x.dados OR x.desc_out IS DISTINCT FROM x.descricao))
               ) ORDER BY x.created_at DESC, x.id) FILTER (WHERE x.rn <= %4$s), '[]'::jsonb)
           ) AS j
      FROM r3 x
      LEFT JOIN public.tenants t ON t.id = x.tenant_id
     GROUP BY x.chave) AS g$q$, v_w, _chaves, _mask, _cap, v_fmt);
END
$function$;

-- auditoria_listar
CREATE OR REPLACE FUNCTION public.auditoria_listar(_filtros jsonb DEFAULT '{}'::jsonb, _cursor jsonb DEFAULT NULL::jsonb, _limite integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_super boolean;
  v_tenant uuid;
  v_mask boolean;
  v_n integer;
  v_cq timestamp with time zone;
  v_cc text;
  v_where text;
  v_ub timestamp with time zone;
  v_hi timestamp with time zone;
  v_lo timestamp with time zone;
  v_dias text[] := ARRAY['1 day', '7 days', '30 days', '120 days', '480 days'];
  v_i integer;
  v_sql text;
  v_r record;
  v_chaves text[];
  v_quandos timestamp with time zone[];
  v_qtds bigint[];
  v_k integer := 0;
  v_acum bigint := 0;
  v_grupos jsonb;
  v_next jsonb;
  v_cap constant integer := 500;
  v_orc constant integer := 5000;
BEGIN
  -- Leitura da Auditoria POR GRUPO (1 clique do Salvar, ou o mesmo instante+pessoa+loja), do mais novo ao mais antigo, com cursor estavel. Quem pode: _auditoria_pode()
  -- (super admin, admin da loja ou "Ver Auditoria"); fora disso 42501. Loja: super admin ve tudo (filtro tenant_id opcional); os demais SO a propria loja (linha sem loja nunca).
  -- Quem nao e admin e nao ve custo recebe os valores de custo/preco ocultos (dados, ficha do excluido, descricao, rotulo e busca). Janela do clique (salvar_id): as linhas de um
  -- mesmo clique ficam a ate 30 minutos umas das outras. Pagina limitada tambem por linhas (5.000; o grupo nunca e cortado ao meio; ao menos 1 grupo).
  IF NOT coalesce(public._auditoria_pode(), false) THEN
    RAISE EXCEPTION 'sem_permissao_ver: auditoria' USING ERRCODE = '42501';
  END IF;
  v_super := coalesce(public.is_super_admin(), false);
  v_tenant := public.get_user_tenant_id();
  v_mask := NOT (v_super OR coalesce(public.is_tenant_admin(), false) OR coalesce(public._pode_ver_custos(), false));
  IF NOT v_super AND (v_tenant IS NULL OR v_tenant = '00000000-0000-0000-0000-000000000000'::uuid) THEN
    RETURN jsonb_build_object('grupos', '[]'::jsonb, 'proximo_cursor', NULL, 'mascarado', v_mask);
  END IF;
  v_n := least(greatest(coalesce(_limite, 50), 1), 500);
  IF _cursor IS NOT NULL AND jsonb_typeof(_cursor) <> 'null' THEN
    IF jsonb_typeof(_cursor) <> 'object' OR nullif(_cursor ->> 'c', '') IS NULL OR NOT pg_input_is_valid(coalesce(_cursor ->> 'q', ''), 'timestamptz') THEN
      RAISE EXCEPTION 'auditoria_cursor_invalido' USING ERRCODE = 'P0001';
    END IF;
    v_cq := (_cursor ->> 'q')::timestamptz;
    v_cc := _cursor ->> 'c';
  END IF;
  v_where := public._auditoria_where(coalesce(_filtros, '{}'::jsonb), v_super, v_tenant, v_mask);
  v_ub := coalesce(v_cq, now());
  v_hi := CASE WHEN v_cq IS NULL THEN 'infinity'::timestamptz ELSE v_cq + interval '30 minutes' END;
  FOR v_i IN 1 .. 6 LOOP
    v_lo := CASE WHEN v_i <= 5 THEN v_ub - v_dias[v_i]::interval ELSE '-infinity'::timestamptz END;
    v_sql := public._auditoria_sql_chaves(v_where, v_lo, v_hi, v_cq, v_cc, v_n + 1);
    v_chaves := ARRAY[]::text[];
    v_quandos := ARRAY[]::timestamp with time zone[];
    v_qtds := ARRAY[]::bigint[];
    FOR v_r IN EXECUTE v_sql LOOP
      v_chaves := v_chaves || v_r.chave;
      v_quandos := v_quandos || v_r.quando;
      v_qtds := v_qtds || v_r.qtd;
    END LOOP;
    EXIT WHEN cardinality(v_chaves) > v_n;
  END LOOP;
  IF cardinality(v_chaves) = 0 THEN
    RETURN jsonb_build_object('grupos', '[]'::jsonb, 'proximo_cursor', NULL, 'mascarado', v_mask);
  END IF;
  FOR v_i IN 1 .. least(cardinality(v_chaves), v_n) LOOP
    IF v_k > 0 AND v_acum + least(v_qtds[v_i], v_cap) > v_orc THEN
      EXIT;
    END IF;
    v_k := v_i;
    v_acum := v_acum + least(v_qtds[v_i], v_cap);
  END LOOP;
  v_sql := public._auditoria_sql_linhas(v_where, v_chaves[1:v_k], v_quandos[v_k] - interval '30 minutes', v_quandos[1], v_mask, v_cap);
  EXECUTE v_sql INTO v_grupos;
  IF cardinality(v_chaves) > v_k THEN
    v_next := jsonb_build_object('q', to_char(v_quandos[v_k] AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'c', v_chaves[v_k]);
  END IF;
  RETURN jsonb_build_object('grupos', coalesce(v_grupos, '[]'::jsonb), 'proximo_cursor', v_next, 'mascarado', v_mask);
END
$function$;

-- auditoria_pessoas
CREATE OR REPLACE FUNCTION public.auditoria_pessoas(_tenant_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_super boolean;
  v_t uuid;
  v_pred text;
  v_pessoas jsonb;
  v_ult timestamp with time zone;
BEGIN
  -- As pessoas que aparecem na Auditoria (o filtro "Pessoa"): so quem tem registro na loja (removidos incluidos: o nome vem da propria linha), e o "Sistema" se houver
  -- registro automatico. Mesma regra de loja de auditoria_listar: super admin ve todas (ou a loja pedida); os demais SO a propria. Varredura "pulando" pelo indice (loja, pessoa).
  IF NOT coalesce(public._auditoria_pode(), false) THEN
    RAISE EXCEPTION 'sem_permissao_ver: auditoria' USING ERRCODE = '42501';
  END IF;
  v_super := coalesce(public.is_super_admin(), false);
  v_t := CASE WHEN v_super THEN _tenant_id ELSE public.get_user_tenant_id() END;
  IF v_super THEN
    v_pred := CASE WHEN v_t IS NULL THEN 'true' ELSE format('l.tenant_id = %L::uuid', v_t) END;
  ELSIF v_t IS NULL OR v_t = '00000000-0000-0000-0000-000000000000'::uuid THEN
    v_pred := 'false';
  ELSE
    v_pred := format('l.tenant_id = %L::uuid', v_t);
  END IF;
  EXECUTE format($q$
    WITH RECURSIVE u(id) AS (
      (SELECT l.user_id FROM public.audit_log l WHERE %1$s AND l.user_id IS NOT NULL ORDER BY l.user_id LIMIT 1)
      UNION ALL
      SELECT (SELECT l.user_id FROM public.audit_log l WHERE %1$s AND l.user_id > u.id ORDER BY l.user_id LIMIT 1) FROM u WHERE u.id IS NOT NULL
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', p.id, 'nome', p.nome, 'removida', p.removida,
                                                 'ultima_acao', to_char(p.ult AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ORDER BY lower(p.nome), p.id), '[]'::jsonb)
      FROM (
        SELECT u.id,
               coalesce(nullif(btrim((SELECT l.user_nome FROM public.audit_log l WHERE %1$s AND l.user_id = u.id AND l.user_nome IS NOT NULL ORDER BY l.created_at DESC LIMIT 1)), ''),
                        nullif(btrim(us.nome), ''), 'Sistema (n' || chr(227) || 'o identificado)') AS nome,
               (us.id IS NULL) AS removida,
               (SELECT max(l.created_at) FROM public.audit_log l WHERE %1$s AND l.user_id = u.id) AS ult
          FROM u LEFT JOIN public.users us ON us.id = u.id
         WHERE u.id IS NOT NULL) AS p$q$, v_pred) INTO v_pessoas;
  EXECUTE format('SELECT max(l.created_at) FROM public.audit_log l WHERE %s AND l.user_id IS NULL', v_pred) INTO v_ult;
  RETURN jsonb_build_object('pessoas', coalesce(v_pessoas, '[]'::jsonb),
    'sistema', CASE WHEN v_ult IS NULL THEN NULL ELSE jsonb_build_object('ultima_acao', to_char(v_ult AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) END);
END
$function$;

-- auditoria_falhas_listar
CREATE OR REPLACE FUNCTION public.auditoria_falhas_listar(_limite integer DEFAULT 50, _tenant_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_n integer;
  v_falhas jsonb;
  v_24h bigint;
BEGIN
  -- As falhas do registro de auditoria COMUM (a gravacao do negocio seguiu): SO super admin. Os demais, mesmo com "Ver Auditoria", recebem 42501. Mais novas primeiro.
  IF NOT (coalesce(public._auditoria_pode(), false) AND coalesce(public.is_super_admin(), false)) THEN
    RAISE EXCEPTION 'sem_permissao_ver: auditoria' USING ERRCODE = '42501';
  END IF;
  v_n := least(greatest(coalesce(_limite, 50), 1), 500);
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'quando', to_char(x.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'tabela', x.tabela, 'operacao', x.operacao,
           'sqlstate', x.sqlstate, 'mensagem', x.mensagem, 'user_id', x.user_id, 'user_nome', x.user_nome, 'tenant_id', x.tenant_id, 'loja_nome', x.loja_nome)
           ORDER BY x.created_at DESC, x.id), '[]'::jsonb)
    INTO v_falhas
    FROM (SELECT f.id, f.created_at, f.tabela, f.operacao, f.sqlstate, f.mensagem, f.user_id, u.nome AS user_nome, f.tenant_id, t.nome AS loja_nome
            FROM public.audit_falhas f
            LEFT JOIN public.users u ON u.id = f.user_id
            LEFT JOIN public.tenants t ON t.id = f.tenant_id
           WHERE (_tenant_id IS NULL OR f.tenant_id = _tenant_id)
           ORDER BY f.created_at DESC, f.id
           LIMIT v_n) AS x;
  SELECT count(*) INTO v_24h FROM public.audit_falhas f
   WHERE f.created_at >= now() - interval '24 hours' AND (_tenant_id IS NULL OR f.tenant_id = _tenant_id);
  RETURN jsonb_build_object('falhas', v_falhas, 'qtd_24h', v_24h);
END
$function$;

REVOKE EXECUTE ON FUNCTION public._auditoria_area(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_area(text) TO service_role;
REVOKE EXECUTE ON FUNCTION public._auditoria_campo_sensivel(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_campo_sensivel(text,text) TO service_role;
REVOKE EXECUTE ON FUNCTION public._auditoria_sem_valor(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_sem_valor(text) TO service_role;
REVOKE EXECUTE ON FUNCTION public._auditoria_dados_mascarados(text,jsonb,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_dados_mascarados(text,jsonb,integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public._auditoria_rotulo_ef(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_rotulo_ef(text,text) TO service_role;
REVOKE EXECUTE ON FUNCTION public._auditoria_descricao_segura(text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_descricao_segura(text,text,text,text) TO service_role;
REVOKE EXECUTE ON FUNCTION public._auditoria_origem_ef(text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_origem_ef(text,uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public._auditoria_pessoa_nome(uuid,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_pessoa_nome(uuid,text,text,text,text) TO service_role;
REVOKE EXECUTE ON FUNCTION public._auditoria_chave(uuid,timestamp with time zone,uuid,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_chave(uuid,timestamp with time zone,uuid,text,uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public._auditoria_verbo_ef(text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_verbo_ef(text,text,text,jsonb) TO service_role;
REVOKE EXECUTE ON FUNCTION public._auditoria_verbo_grupo(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_verbo_grupo(text[]) TO service_role;
REVOKE EXECUTE ON FUNCTION public._auditoria_where(jsonb,boolean,uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_where(jsonb,boolean,uuid,boolean) TO service_role;
REVOKE EXECUTE ON FUNCTION public._auditoria_sql_chaves(text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_sql_chaves(text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public._auditoria_sql_linhas(text,text[],timestamp with time zone,timestamp with time zone,boolean,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_sql_linhas(text,text[],timestamp with time zone,timestamp with time zone,boolean,integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public.auditoria_listar(jsonb,jsonb,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auditoria_listar(jsonb,jsonb,integer) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.auditoria_pessoas(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auditoria_pessoas(uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.auditoria_falhas_listar(integer,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auditoria_falhas_listar(integer,uuid) TO authenticated, service_role;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._auditoria_area(text)', '8ee7861b2df3a8b3aeadf4355534a1ea', '_auditoria_area'),
      ('public._auditoria_campo_sensivel(text,text)', 'f354464a997b3d61a91b4ad4b52d4449', '_auditoria_campo_sensivel'),
      ('public._auditoria_sem_valor(text)', '098a59667acf8fedaa82908f99e1f161', '_auditoria_sem_valor'),
      ('public._auditoria_dados_mascarados(text,jsonb,integer)', '1b6c20791b51ec77ca9e88414dc88177', '_auditoria_dados_mascarados'),
      ('public._auditoria_rotulo_ef(text,text)', '1b7467e4f96ba1ab45b4db1f10dff00d', '_auditoria_rotulo_ef'),
      ('public._auditoria_descricao_segura(text,text,text,text)', '0f9a0dd8f9d97a4a864678f2b43d8163', '_auditoria_descricao_segura'),
      ('public._auditoria_origem_ef(text,uuid)', '82c514c73786cc117e91f0d64434e027', '_auditoria_origem_ef'),
      ('public._auditoria_pessoa_nome(uuid,text,text,text,text)', 'b17a9580cfcf02b8d059a731287f92bb', '_auditoria_pessoa_nome'),
      ('public._auditoria_chave(uuid,timestamp with time zone,uuid,text,uuid)', '866f573c94fe1fc939d60366fc0ccd9e', '_auditoria_chave'),
      ('public._auditoria_verbo_ef(text,text,text,jsonb)', '8ad42d761e8daf02791b8a3bf6d21506', '_auditoria_verbo_ef'),
      ('public._auditoria_verbo_grupo(text[])', '0831cf92981523ef65af49c43e82c4e7', '_auditoria_verbo_grupo'),
      ('public._auditoria_where(jsonb,boolean,uuid,boolean)', '7636f2a6203180c4d82d1f7261db3c7a', '_auditoria_where'),
      ('public._auditoria_sql_chaves(text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,integer)', 'dd18aed86c4ea3ef86645d3a19228e9a', '_auditoria_sql_chaves'),
      ('public._auditoria_sql_linhas(text,text[],timestamp with time zone,timestamp with time zone,boolean,integer)', '7307e976065fab5f53a30136e3148160', '_auditoria_sql_linhas'),
      ('public.auditoria_listar(jsonb,jsonb,integer)', 'b9505e5919b560d1fd48b3ce00a04fc7', 'auditoria_listar'),
      ('public.auditoria_pessoas(uuid)', '9684d2518098168ee24ec61eafa6c875', 'auditoria_pessoas'),
      ('public.auditoria_falhas_listar(integer,uuid)', 'ab5c2139c88b80e1aee8c7a599f2a03d', 'auditoria_falhas_listar')
    ) AS x(sig, depois, nome) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'audg650_pos: % nao existe', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v <> r.depois THEN
      RAISE EXCEPTION 'audg650_pos: % ficou com md5 % (esperado %)', r.sig, v, r.depois USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = r.nome) <> 1 THEN
      RAISE EXCEPTION 'audg650_pos: % tem mais de 1 assinatura', r.nome USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0)
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'audg650_pos: % com EXECUTE errado (anon/PUBLIC nao; service_role sim)', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF (r.nome IN ('auditoria_listar', 'auditoria_pessoas', 'auditoria_falhas_listar')) <> has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'audg650_pos: % com EXECUTE de authenticated errado (so as 3 publicas)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_trgm' AND n.nspname = 'extensions') THEN
    RAISE EXCEPTION 'audg650_pos: pg_trgm tem de estar no schema extensions' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
