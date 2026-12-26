-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 2 do plano: as 10 FUNCOES PURAS da regua, do veredito e do limite da saida de coluna (D9). So funcoes novas: nenhuma tabela, coluna, gatilho ou funcao
-- existente muda, e nada entra em vigor (as Tasks 3+ e as telas e que CHAMAM estas funcoes). Sem a lista do super admin preenchida (993000), _obrig_ativo = false e nada e exigido.
-- O QUE FAZ (todas em public, todas SEM EXECUTE para PUBLIC/anon/authenticated - invariante 9; so as funcoes SECURITY DEFINER do banco chamam):
--   1) _obrig_unidades() jsonb IMMUTABLE = { "<unidade>": ["<condicao>", ...] }: a coluna "Unidades" da secao 7.4 INVERTIDA (col:<coluna> do card, tab:<tabela> filha, pa:/pi:<coluna> do produto comprado) + as unidades de
--      "outra mudanca" com []. Gerada por script a partir da tabela do plano (108 unidades; as condicoes de cada uma na ordem do catalogo).
--   2) _obrig_cfg(loja) jsonb STABLE DEFINER = { permitidos: text[], colunas: { proprio: {}, comprado: {} }, exige_envio: bool }. NORMALIZA E NUNCA LANCA: o admin da loja tem UPDATE cru em tenant_config (policy tenant_update), entao
--      obrig_colunas pode ter qualquer lixo: nao-objeto vira {}; proprio/comprado que nao for objeto vira {}; par cujo valor nao for TEXTO nao vazio e ignorado; chave fora do catalogo e ignorada. Loja sem linha = permitidos [].
--   3) _obrig_ativo(loja) boolean STABLE DEFINER = existe chave de permitidos com coluna escolhida em algum dos 2 fluxos (o freio geral: o _down desta migration a faz devolver false).
--   4) _obrig_na_comprado() text[] IMMUTABLE = as 18 chaves que NAO se aplicam ao produto comprado: as 7 de _kanban_cond_na_comprado() + 11 (aviamento, insumo, M.O., modelista, piloteiro, datas do desenho/aprovacao, 4 anexos);
--      3 das 18 nao estao no catalogo, entao sobram 24 do catalogo para os comprados. Lista LITERAL (nao chama a do kanban): o teste comprado_24 confere que as 7 estao dentro. A lista so pode AUMENTAR.
--   5) _obrig_colunas_efetivas(loja, comprado, fluxo = NULL) jsonb STABLE DEFINER = { condicao: coluna } so das chaves de permitidos (interseccao com o catalogo; no comprado, menos _obrig_na_comprado()) cuja coluna escolhida,
--      depois de lower+btrim, esta no fluxo do card (coluna fora do fluxo = chave ausente, C7). Fluxo = o informado (a derivacao passa o da config que recebeu) ou o da config da loja.
--   6) _obrig_exigidos(loja, comprado, status) text[] STABLE DEFINER = as chaves exigidas na coluna do card, na ordem do catalogo. Status nulo/vazio/Reprovado/fora do fluxo = nada. O Reprovado FICA DENTRO do fluxo real do board
--      (depois de uma coluna e antes de outra): por isso e testado ANTES de qualquer posicao.
--   7) _obrig_veredito(exigidos, depois, unidades, regra3) text[] IMMUTABLE = a regra 7.3 (D8/R3): [] = passa, senao os exigidos vazios na ordem do catalogo; regra3 = false e a trava dura da gravacao direta (R2).
--   8) _obrig_limite_puro(fluxo, colunas, cond, status) jsonb IMMUTABLE = a conta de 7.7 (D9): { limite, faltam }. Teto = a menor posicao entre as colunas dos campos ainda vazios; limite = o mais adiantado entre o teto e a
--      coluna do card (status vazio/Reprovado/fora do fluxo conta como a 1a coluna); faltam = os vazios com coluna ate o limite.
--   9) _obrig_destino_ok(fluxo, limite, para) boolean IMMUTABLE = o destino esta ate o limite (voltar e ir para Reprovado sao livres; limite nulo = livre; destino/limite fora do fluxo = livre: outras guardas cuidam).
--  10) _obrig_capar_derivacao(d, fluxo, lim, reqs) jsonb IMMUTABLE = recorta a saida de _kanban_derivar_puro no limite. R6 (coluna manual): o kanban automatico nunca grava card em coluna manual; quando o limite e manual e o card nao esta
--      preso nela, o MOTOR para na ultima coluna automatica ANTES do limite (sem nenhuma, na 1a coluna: o card fica onde esta). O LIMITE nao muda (a pessoa pode arrastar ate a coluna manual); so o ponto de parada do motor.
-- COMPRADOS (Task 2, Step 6): as 24 chaves do catalogo que valem para PA/PI foram conferidas contra o codigo; TODAS tem caminho de tela que preenche e salva, nenhuma foi acrescentada a lista:
--   categoria/subcategoria1/subcategoria2/estilista/linha/colecao/subcolecao/semana/mes/ano/ncm/titulo/keywords/descricao/peso/dimensoes = Sheet do card, secao 1 (sempre visivel no comprado: revenda-config.ts:68),
--     InfoGeraisSecao.tsx (estilista ~174, ncm ~240, categoria ~272, sub1 ~279, sub2 ~286, titulo ~342, descricao ~386, peso ~411, dimensoes ~412) e ColecaoCampos.tsx (63-103); categoria/sub1/sub2 tambem em ProdutoCard.tsx:263-265.
--   fornecedor_definido = FornecedorSelect em ProdutoCard.tsx:824 (PA) e ProdutoImportadoCard.tsx:662 (PI); no banco vale _sku_fornecedor_modelo(m.id) is not null (910000:98).
--   preco_venda/preco_atacado = ProdutoCard.tsx:1073/1087 e ProdutoImportadoCard.tsx:222-223; preco_anterior = PrecoTabela.tsx:284 e RevendaSetores.tsx:145 (so no Sheet, secao 5: exige poder ver custos).
--   data_lancamento/data_lancamento_real = PlanejamentoDetail.tsx:2608/2616; anexo_modelo = PlanejamentoDetail.tsx:2544 (PhotoList); grade_preenchida = useGradeComprado.ts / comprado.ts (secao 4, default ligada) e a grade do ProdutoCard/PI.
--   RESSALVA (config da loja, nao do banco): as secoes 4/5/6 do comprado podem ser DESLIGADAS no Fluxo de Revenda; chave exigida cuja secao a loja desligou nao tem onde ser preenchida (tratar na tela da Task de configuracao).
-- FUNCOES NOVAS, NADA REDEFINIDO: a guarda obrig994_fn recusa se uma das 10 ja existe com OUTRO texto (md5 fora de DEPOIS/NEUTRO abaixo) ou se existe sobrecarga estranha; reaplicar sobre o proprio resultado ou sobre o _down e no-op/idempotente.
-- DEPENDE DE: 993000 (catalogo, tabela do nivel 1, 2 colunas de tenant_config) e das funcoes do kanban de uso interno (norm, fluxo, coluna manual). Nenhuma trava de tabela (so CREATE FUNCTION): qualquer horario.
-- DEPLOY: banco ANTES do site; ordem da frente: 993000 -> 994000 -> ... -> 998500 -> SITE. As migrations seguintes CITAM estas funcoes: nao desfazer (nem o _down_drop) sem desfazer antes as seguintes (LIFO).
-- VOLTA: supabase/rollback/20261231994000_obrig_regua_veredito_down.sql (troca as 5 funcoes que decidem por versoes NEUTRAS - ativo=false, exigidos/veredito={}, colunas_efetivas={}, limite sem teto: o freio geral, que NAO
--   recusa por causa das migrations seguintes porque as neutraliza) e, depois e opcional, ..._down_drop.sql (DROP das 10; recusa enquanto outra funcao as citar).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public._obrig_unidades()                                       DEPOIS 823fddb198294f5bbbc21665b22b400a
--   public._obrig_na_comprado()                                    DEPOIS f8d085ac9ba72105313e4b93fb5e6e65
--   public._obrig_cfg(uuid)                                        DEPOIS df5ae05718ffca52be1d7ab08ddea6fc
--     (2o texto aceito pela guarda da ida, so para soltar o freio: 2aaea989fa7f3dcfd18a8c2ef64ef9f5 = o texto da 999500; o _down daqui nao o toca)
--   public._obrig_ativo(uuid)                                      DEPOIS 19efe57fbce83f6544594026159d8f62   NEUTRO 12afee7f227ea0580d529229b48c3385
--   public._obrig_colunas_efetivas(uuid,boolean,text[])            DEPOIS aede07c7c6b55f91781241a76dbd19c4   NEUTRO ad46371ef69e69903aad4763288274fa
--   public._obrig_exigidos(uuid,boolean,text)                      DEPOIS 10c64ebd1f764576302ade6f60dbcd3a   NEUTRO 6bf13cddb7933cb35a820a1e04fb0680
--   public._obrig_veredito(text[],jsonb,text[],boolean)            DEPOIS 8d3aea7ad9693b0d671a9e07fb5b2bb2   NEUTRO 5f5df9b1948b347bdc75b36f5031e89e
--   public._obrig_limite_puro(text[],jsonb,jsonb,text)             DEPOIS 591681625550b2678a0a6b81657569c3   NEUTRO 87866bfbdd3b6007c4dccb8eb6a1b5a0
--   public._obrig_destino_ok(text[],text,text)                     DEPOIS ec4fe0f1cf288e6bd0eb99d880e32693
--   public._obrig_capar_derivacao(jsonb,text[],jsonb,jsonb)        DEPOIS 0fd865c8d577dd2a35b4d7738a6ec672
-- =============================================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  IF to_regprocedure('public._obrig_catalogo()') IS NULL
     OR to_regclass('public.tenant_config_obrig_permitidos') IS NULL
     OR (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname IN ('obrig_colunas', 'obrig_exige_envio') AND NOT attisdropped) <> 2 THEN
    RAISE EXCEPTION 'obrig994_dep: a 20261231993000_obrig_config precisa estar aplicada antes (catalogo, tabela do nivel 1 e as 2 colunas de tenant_config)' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._kanban_norm(text)') IS NULL OR to_regprocedure('public._kanban_fluxo(jsonb,boolean)') IS NULL
     OR to_regprocedure('public._kanban_coluna_manual(text,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'obrig994_dep: faltam as funcoes do kanban de uso interno (_kanban_norm, _kanban_fluxo, _kanban_coluna_manual)' USING ERRCODE = 'P0001';
  END IF;
  -- sobrecarga estranha: o mesmo nome de uma das 10 com OUTRA lista de argumentos
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['_obrig_unidades', '_obrig_na_comprado', '_obrig_cfg', '_obrig_ativo', '_obrig_colunas_efetivas', '_obrig_exigidos', '_obrig_veredito', '_obrig_limite_puro', '_obrig_destino_ok', '_obrig_capar_derivacao']))
     <> (SELECT count(*) FROM unnest(ARRAY['public._obrig_unidades()', 'public._obrig_na_comprado()', 'public._obrig_cfg(uuid)', 'public._obrig_ativo(uuid)', 'public._obrig_colunas_efetivas(uuid,boolean,text[])', 'public._obrig_exigidos(uuid,boolean,text)', 'public._obrig_veredito(text[],jsonb,text[],boolean)', 'public._obrig_limite_puro(text[],jsonb,jsonb,text)', 'public._obrig_destino_ok(text[],text,text)', 'public._obrig_capar_derivacao(jsonb,text[],jsonb,jsonb)']) AS s(s) WHERE to_regprocedure(s.s) IS NOT NULL) THEN
    RAISE EXCEPTION 'obrig994_fn: ja existe funcao com o nome de uma das 10 e com OUTRA assinatura - confira antes de aplicar' USING ERRCODE = 'P0001';
  END IF;
  -- as que ja existem tem de estar no texto DEPOIS (esta migration) ou no NEUTRO (o _down); outro texto = outra mudanca por cima. _obrig_cfg tem o texto da 999500 e _obrig_unidades o da 999600 como 2o aceito: o freio geral (o _down daqui) nao a toca, e soltar o freio (994000, 998600, 999500) parte dele
  FOR r IN SELECT x.sig, x.depois, x.neutro FROM (VALUES
      ('public._obrig_unidades()', '823fddb198294f5bbbc21665b22b400a', '7177f0b4d5ac582d2095535f6730c778'),
      ('public._obrig_na_comprado()', 'f8d085ac9ba72105313e4b93fb5e6e65', NULL::text),
      ('public._obrig_cfg(uuid)', 'df5ae05718ffca52be1d7ab08ddea6fc', '2aaea989fa7f3dcfd18a8c2ef64ef9f5'),
      ('public._obrig_ativo(uuid)', '19efe57fbce83f6544594026159d8f62', '12afee7f227ea0580d529229b48c3385'),
      ('public._obrig_colunas_efetivas(uuid,boolean,text[])', 'aede07c7c6b55f91781241a76dbd19c4', 'ad46371ef69e69903aad4763288274fa'),
      ('public._obrig_exigidos(uuid,boolean,text)', '10c64ebd1f764576302ade6f60dbcd3a', '6bf13cddb7933cb35a820a1e04fb0680'),
      ('public._obrig_veredito(text[],jsonb,text[],boolean)', '8d3aea7ad9693b0d671a9e07fb5b2bb2', '5f5df9b1948b347bdc75b36f5031e89e'),
      ('public._obrig_limite_puro(text[],jsonb,jsonb,text)', '591681625550b2678a0a6b81657569c3', '87866bfbdd3b6007c4dccb8eb6a1b5a0'),
      ('public._obrig_destino_ok(text[],text,text)', 'ec4fe0f1cf288e6bd0eb99d880e32693', NULL::text),
      ('public._obrig_capar_derivacao(jsonb,text[],jsonb,jsonb)', '0fd865c8d577dd2a35b4d7738a6ec672', NULL::text)
    ) AS x(sig, depois, neutro) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.neutro THEN
        RAISE EXCEPTION 'obrig994_fn: % ja existe com texto inesperado (md5 %) - outra mudanca por cima; gere de novo', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- ======================================================================================================================================
-- 1) _obrig_unidades(): a coluna "Unidades" da secao 7.4 INVERTIDA (unidade -> condicoes), mais as unidades de "outra mudanca" com []
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_unidades()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(jsonb_object_agg(g.u, g.conds), '{}'::jsonb)
    FROM (
      SELECT v.u,
             coalesce(to_jsonb(array_agg(v.c ORDER BY array_position(public._obrig_catalogo(), v.c)) FILTER (WHERE v.c IS NOT NULL)), '[]'::jsonb) AS conds
        FROM (VALUES
          ('col:altura_cm', 'dimensoes_preenchidas'),
          ('col:ano_id', 'ano_definido'),
          ('col:categoria_principal_id', 'categoria_definida'),
          ('col:colecao', 'colecao_preenchida'),
          ('col:colecao_id', 'colecao_preenchida'),
          ('col:comprimento_cm', 'dimensoes_preenchidas'),
          ('col:conjunto_id', NULL),
          ('col:croqui_url', 'anexo_croqui'),
          ('col:custos_adicionais', NULL),
          ('col:data_aprovacao', 'data_aprovacao'),
          ('col:data_desenho_tecnico', 'data_desenho_tecnico'),
          ('col:data_lancamento', 'colecao_preenchida'),
          ('col:data_lancamento', 'subcolecao_preenchida'),
          ('col:data_lancamento', 'lancamento_semana_preenchido'),
          ('col:data_lancamento', 'data_lancamento_preenchida'),
          ('col:data_lancamento_real', 'data_lancamento_real_preenchida'),
          ('col:descricao_produto', 'descricao_produto_preenchida'),
          ('col:desenho_tecnico_url', 'desenho_tecnico_anexado'),
          ('col:estilista_id', 'estilista_definido'),
          ('col:ficha_medida_url', 'ficha_medida_anexada'),
          ('col:fotos_modelo', 'anexo_modelo'),
          ('col:fotos_referencia', 'fotos_referencia_anexadas'),
          ('col:keywords', 'keywords_preenchidas'),
          ('col:largura_cm', 'dimensoes_preenchidas'),
          ('col:linha_id', 'linha_definida'),
          ('col:mes_id', 'mes_definido'),
          ('col:molde', 'molde_preenchido'),
          ('col:ncm', 'ncm_preenchido'),
          ('col:nome', NULL),
          ('col:observacoes_gerais', NULL),
          ('col:observacoes_mao_obra', NULL),
          ('col:observacoes_tecnicas', NULL),
          ('col:origem', NULL),
          ('col:peso_kg', 'peso_preenchido'),
          ('col:preco_anterior', 'preco_anterior_preenchido'),
          ('col:preco_atacado', 'preco_atacado_preenchido'),
          ('col:preco_venda', 'preco_venda_preenchido'),
          ('col:semana', 'lancamento_semana_preenchido'),
          ('col:subcategoria1_id', 'subcategoria1_definida'),
          ('col:subcategoria2_id', 'subcategoria2_definida'),
          ('col:subcolecao', 'subcolecao_preenchida'),
          ('col:tamanho_tipo', NULL),
          ('col:tecidos_planejados', 'fornecedor_definido'),
          ('col:tecidos_planejados', 'tecido_planejado'),
          ('col:tecidos_planejados', 'grade_todas_variantes'),
          ('col:tecidos_planejados', 'tecido_com_variante'),
          ('col:titulo_pagina', 'titulo_pagina_preenchido'),
          ('col:versao', NULL),
          ('pa:categoria_id', 'categoria_definida'),
          ('pa:categoria_tecido_id', NULL),
          ('pa:colecao_id', NULL),
          ('pa:composicao', NULL),
          ('pa:desconto_pct', NULL),
          ('pa:empresa_id', 'fornecedor_definido'),
          ('pa:foto_url', 'anexo_modelo'),
          ('pa:grade_proporcao', NULL),
          ('pa:grupo_id', NULL),
          ('pa:linha_id', 'linha_definida'),
          ('pa:markup_atacado', 'preco_atacado_preenchido'),
          ('pa:markup_varejo', 'preco_venda_preenchido'),
          ('pa:material_aviamento_id', NULL),
          ('pa:nome', NULL),
          ('pa:preco_atacado_fixo', 'preco_atacado_preenchido'),
          ('pa:preco_varejo_fixo', 'preco_venda_preenchido'),
          ('pa:ref_fornecedor', NULL),
          ('pa:representante_id', NULL),
          ('pa:semana', NULL),
          ('pa:subcategoria1_id', 'subcategoria1_definida'),
          ('pa:subcategoria2_id', 'subcategoria2_definida'),
          ('pa:subcolecao', NULL),
          ('pa:tamanho_tipo', NULL),
          ('pa:valor_unitario', NULL),
          ('pi:categoria_id', NULL),
          ('pi:categoria_tecido_id', NULL),
          ('pi:colecao_id', NULL),
          ('pi:composicao', NULL),
          ('pi:cotacao_final', NULL),
          ('pi:cotacao_ref', NULL),
          ('pi:data_entrega', NULL),
          ('pi:data_pedido', NULL),
          ('pi:data_prevista', NULL),
          ('pi:desconto_pct', NULL),
          ('pi:empresa_id', 'fornecedor_definido'),
          ('pi:foto_url', 'anexo_modelo'),
          ('pi:grade_proporcao', NULL),
          ('pi:grupo_id', NULL),
          ('pi:linha_id', 'linha_definida'),
          ('pi:markup_atacado', 'preco_atacado_preenchido'),
          ('pi:markup_varejo', 'preco_venda_preenchido'),
          ('pi:material_aviamento_id', NULL),
          ('pi:moeda_compra', NULL),
          ('pi:moeda_intermediaria', NULL),
          ('pi:nome', NULL),
          ('pi:peso_kg', NULL),
          ('pi:preco_atacado_fixo', 'preco_atacado_preenchido'),
          ('pi:preco_varejo_fixo', 'preco_venda_preenchido'),
          ('pi:ref_fornecedor', NULL),
          ('pi:representante_id', NULL),
          ('pi:semana', NULL),
          ('pi:subcategoria1_id', NULL),
          ('pi:subcategoria2_id', NULL),
          ('pi:subcolecao', NULL),
          ('pi:tamanho_tipo', NULL),
          ('pi:transporte_m2', NULL),
          ('pi:valor_unitario', NULL),
          ('pi:valor_unitario_m1', NULL),
          ('tab:modelo_aviamentos', 'aviamento_definido'),
          ('tab:modelo_colaboradores', 'modelista_definido'),
          ('tab:modelo_colaboradores', 'piloteiro_definido'),
          ('tab:modelo_etiquetas', 'insumo_definido'),
          ('tab:modelo_grades', 'grade_preenchida'),
          ('tab:modelo_grades', 'grade_todas_variantes'),
          ('tab:modelo_servico_mo', 'servico_mo_preenchido'),
          ('tab:modelo_tecidos', 'fornecedor_definido'),
          ('tab:modelo_tecidos', 'tecido_planejado'),
          ('tab:modelo_tecidos', 'grade_todas_variantes'),
          ('tab:modelo_tecidos', 'tecido_com_variante'),
          ('tab:produto_acabado_variantes', NULL),
          ('tab:produto_importado_variantes', NULL)
        ) AS v(u, c)
       GROUP BY v.u
    ) g;
$function$;

-- ======================================================================================================================================
-- 2) _obrig_na_comprado(): o que NAO se aplica ao produto comprado (PA/PI) - 18 chaves, lista literal
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_na_comprado()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT ARRAY[
    'tecido_planejado', 'tecido_com_variante', 'grade_todas_variantes', 'cad_preenchido',
    'enviado_cad', 'grade_cortada_lancada', 'molde_preenchido',
    'aviamento_definido', 'insumo_definido', 'servico_mo_preenchido', 'modelista_definido',
    'piloteiro_definido', 'data_desenho_tecnico', 'data_aprovacao', 'anexo_croqui',
    'desenho_tecnico_anexado', 'fotos_referencia_anexadas', 'ficha_medida_anexada'
  ]::text[];
$function$;

-- ======================================================================================================================================
-- 3) _obrig_cfg(loja): a config NORMALIZADA - nunca lanca, qualquer lixo em obrig_colunas vira "nao exigir"
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_cfg(_tenant uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH oc AS (
    SELECT CASE WHEN jsonb_typeof(tc.obrig_colunas) = 'object' THEN tc.obrig_colunas ELSE '{}'::jsonb END AS j,
           tc.obrig_exige_envio AS ee
      FROM (SELECT 1) AS um
      LEFT JOIN public.tenant_config tc ON tc.tenant_id = _tenant
  ), niv AS (
    SELECT n.nivel,
           coalesce((SELECT jsonb_object_agg(e.key, e.value)
                       FROM jsonb_each(CASE WHEN jsonb_typeof(oc.j -> n.nivel) = 'object' THEN oc.j -> n.nivel ELSE '{}'::jsonb END) AS e(key, value)
                      WHERE e.key = ANY (public._obrig_catalogo())
                        AND jsonb_typeof(e.value) = 'string'
                        AND btrim(e.value #>> '{}') <> ''), '{}'::jsonb) AS obj
      FROM oc, (VALUES ('proprio'), ('comprado')) AS n(nivel)
  )
  SELECT jsonb_build_object(
    'permitidos', to_jsonb(ARRAY(
      SELECT k.k
        FROM unnest(public._obrig_catalogo()) WITH ORDINALITY AS k(k, o)
       WHERE k.k = ANY (coalesce((SELECT p.campos FROM public.tenant_config_obrig_permitidos p WHERE p.tenant_id = _tenant), '{}'::text[]))
       ORDER BY k.o)),
    'colunas', (SELECT jsonb_object_agg(niv.nivel, niv.obj) FROM niv),
    'exige_envio', coalesce((SELECT oc.ee FROM oc), true));
$function$;

-- ======================================================================================================================================
-- 4) _obrig_ativo(loja): ha alguma chave liberada com coluna escolhida em algum dos 2 fluxos? (o freio geral)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_ativo(_tenant uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM (SELECT public._obrig_cfg(_tenant) AS j) c,
           jsonb_array_elements_text(c.j -> 'permitidos') AS p(k)
     WHERE (c.j -> 'colunas' -> 'proprio') ? p.k OR (c.j -> 'colunas' -> 'comprado') ? p.k);
$function$;

-- ======================================================================================================================================
-- 5) _obrig_colunas_efetivas(loja, comprado, fluxo): { condicao: coluna } das exigencias que valem de fato
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_colunas_efetivas(_tenant uuid, _comprado boolean, _fluxo text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH cfg AS (
    SELECT public._obrig_cfg(_tenant) AS j
  ), fl AS (
    SELECT coalesce(_fluxo, public._kanban_fluxo(
             jsonb_build_object('status_kanban', tc.status_kanban, 'revenda_kanban_colunas', tc.revenda_kanban_colunas),
             coalesce(_comprado, false))) AS f
      FROM (SELECT 1) AS um
      LEFT JOIN public.tenant_config tc ON tc.tenant_id = _tenant
  )
  SELECT coalesce(jsonb_object_agg(k.k, to_jsonb(public._kanban_norm(e.v))), '{}'::jsonb)
    FROM cfg, fl, unnest(public._obrig_catalogo()) AS k(k),
         LATERAL (SELECT cfg.j -> 'colunas' -> CASE WHEN coalesce(_comprado, false) THEN 'comprado' ELSE 'proprio' END ->> k.k AS v) e
   WHERE (cfg.j -> 'permitidos') ? k.k
     AND e.v IS NOT NULL
     AND (NOT coalesce(_comprado, false) OR k.k <> ALL (public._obrig_na_comprado()))
     AND public._kanban_norm(e.v) = ANY (fl.f);
$function$;

-- ======================================================================================================================================
-- 6) _obrig_exigidos(loja, comprado, status): o que e exigido na coluna em que o card esta
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_exigidos(_tenant uuid, _comprado boolean, _status text)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_st    text := public._kanban_norm(_status);
  v_fluxo text[];
  v_pos   int;
  v_cols  jsonb;
BEGIN
  -- sem etapa ou Reprovado: nada exigido (o Reprovado fica DENTRO do fluxo do board: testado antes de qualquer posicao)
  IF v_st = '' OR v_st = 'reprovado' THEN
    RETURN '{}'::text[];
  END IF;
  SELECT public._kanban_fluxo(
           jsonb_build_object('status_kanban', tc.status_kanban, 'revenda_kanban_colunas', tc.revenda_kanban_colunas),
           coalesce(_comprado, false))
    INTO v_fluxo
    FROM (SELECT 1) AS um
    LEFT JOIN public.tenant_config tc ON tc.tenant_id = _tenant;
  v_pos := array_position(v_fluxo, v_st);
  IF v_pos IS NULL THEN
    RETURN '{}'::text[];
  END IF;
  v_cols := public._obrig_colunas_efetivas(_tenant, _comprado, v_fluxo);
  RETURN ARRAY(
    SELECT k.k
      FROM unnest(public._obrig_catalogo()) WITH ORDINALITY AS k(k, o)
     WHERE v_cols ? k.k
       AND v_pos >= array_position(v_fluxo, v_cols ->> k.k)
     ORDER BY k.o);
END
$function$;

-- ======================================================================================================================================
-- 7) _obrig_veredito(exigidos, depois, unidades, regra3): a regra 7.3 (pura)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_veredito(_exigidos text[], _depois jsonb, _unidades text[], _regra3 boolean)
 RETURNS text[]
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_dep    jsonb := CASE WHEN jsonb_typeof(_depois) = 'object' THEN _depois ELSE '{}'::jsonb END;
  v_un     jsonb := public._obrig_unidades();
  v_vazios text[];
BEGIN
  v_vazios := ARRAY(
    SELECT x.k
      FROM (SELECT DISTINCT e.k FROM unnest(coalesce(_exigidos, '{}'::text[])) AS e(k) WHERE e.k IS NOT NULL) x
     WHERE (v_dep -> x.k) IS DISTINCT FROM 'true'::jsonb
     ORDER BY array_position(public._obrig_catalogo(), x.k), x.k);
  -- 1. nenhum exigido vazio depois: passa
  IF cardinality(v_vazios) = 0 THEN
    RETURN '{}'::text[];
  END IF;
  -- 2. nada de dado do produto mudou: passa
  IF cardinality(coalesce(_unidades, '{}'::text[])) = 0 THEN
    RETURN '{}'::text[];
  END IF;
  -- 3. (so com a regra 3) toda unidade mudada pertence a alguma condicao EXIGIDA e CUMPRIDA depois: passa.
  --    Unidade desconhecida ou de "outra mudanca" ([]) nao pertence a nenhuma: recusa.
  IF coalesce(_regra3, false) AND NOT EXISTS (
       SELECT 1
         FROM unnest(_unidades) AS u(u)
        WHERE NOT EXISTS (
                SELECT 1
                  FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(v_un -> u.u) = 'array' THEN v_un -> u.u ELSE '[]'::jsonb END) AS c(c)
                 WHERE c.c = ANY (_exigidos) AND (v_dep -> c.c) = 'true'::jsonb)) THEN
    RETURN '{}'::text[];
  END IF;
  -- 4. senao: recusa, com todos os exigidos vazios
  RETURN v_vazios;
END
$function$;

-- ======================================================================================================================================
-- 8) _obrig_limite_puro(fluxo, colunas, cond, status): a conta de 7.7 (pura)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_limite_puro(_fluxo text[], _colunas jsonb, _cond jsonb, _status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_col    jsonb := CASE WHEN jsonb_typeof(_colunas) = 'object' THEN _colunas ELSE '{}'::jsonb END;
  v_st     text  := public._kanban_norm(_status);
  v_teto   int;
  v_atual  int;
  v_lim    int;
  v_faltam text[];
BEGIN
  -- teto = a menor posicao, no fluxo, entre as colunas dos campos ainda vazios (coluna fora do fluxo nao conta)
  SELECT min(array_position(_fluxo, e.value #>> '{}'))
    INTO v_teto
    FROM jsonb_each(v_col) AS e(key, value)
   WHERE jsonb_typeof(e.value) = 'string'
     AND (_cond -> e.key) IS DISTINCT FROM 'true'::jsonb;
  IF v_teto IS NULL THEN
    RETURN jsonb_build_object('limite', NULL::text, 'faltam', '[]'::jsonb);
  END IF;
  -- sem etapa, Reprovado (que fica DENTRO do fluxo) ou fora do fluxo: conta como a 1a coluna
  v_atual := CASE WHEN v_st = '' OR v_st = 'reprovado' THEN 1 ELSE coalesce(array_position(_fluxo, v_st), 1) END;
  v_lim := greatest(v_teto, v_atual);
  v_faltam := ARRAY(
    SELECT x.k
      FROM (SELECT e.key AS k
              FROM jsonb_each(v_col) AS e(key, value)
             WHERE jsonb_typeof(e.value) = 'string'
               AND array_position(_fluxo, e.value #>> '{}') <= v_lim
               AND (_cond -> e.key) IS DISTINCT FROM 'true'::jsonb) x
     ORDER BY array_position(public._obrig_catalogo(), x.k), x.k);
  RETURN jsonb_build_object('limite', _fluxo[v_lim], 'faltam', to_jsonb(v_faltam));
END
$function$;

-- ======================================================================================================================================
-- 9) _obrig_destino_ok(fluxo, limite, para): o destino cai ate o limite? (voltar e Reprovado sao livres)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_destino_ok(_fluxo text[], _limite text, _para text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_p  text := public._kanban_norm(_para);
  v_pp int;
  v_pl int;
BEGIN
  IF _limite IS NULL OR v_p = '' OR v_p = 'reprovado' THEN
    RETURN true;
  END IF;
  v_pp := array_position(_fluxo, v_p);
  v_pl := array_position(_fluxo, public._kanban_norm(_limite));
  IF v_pp IS NULL OR v_pl IS NULL THEN
    RETURN true;  -- destino ou limite fora do fluxo: outras guardas cuidam
  END IF;
  RETURN v_pp <= v_pl;
END
$function$;

-- ======================================================================================================================================
-- 10) _obrig_capar_derivacao(d, fluxo, lim, reqs): recorta a derivacao do motor no limite (com a R6 da coluna manual)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_capar_derivacao(_d jsonb, _fluxo text[], _lim jsonb, _reqs jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_lim    text := _lim ->> 'limite';
  v_pl     int;
  v_fixado boolean := coalesce((_d -> 'fixado') = 'true'::jsonb, false);
  v_parada text;
  v_pa     int;
  v_pp     int;
  v_pf     text;
  v_out    jsonb;
BEGIN
  IF _d IS NULL OR (_d -> 'derivavel') IS DISTINCT FROM 'true'::jsonb OR v_lim IS NULL THEN
    RETURN _d;
  END IF;
  v_pl := array_position(_fluxo, v_lim);
  IF v_pl IS NULL THEN
    RETURN _d;
  END IF;
  -- parada do motor: o proprio limite, salvo limite em coluna MANUAL com o card nao preso nela (R6): a ultima coluna automatica
  -- antes dele; sem nenhuma, a 1a coluna (o piso do motor: o card fica onde esta)
  IF public._kanban_coluna_manual(v_lim, _reqs) AND NOT (v_fixado AND public._kanban_norm(_d ->> 'resultado') = v_lim) THEN
    SELECT f.col INTO v_parada
      FROM unnest(_fluxo) WITH ORDINALITY AS f(col, o)
     WHERE f.o < v_pl AND NOT public._kanban_coluna_manual(f.col, _reqs)
     ORDER BY f.o DESC
     LIMIT 1;
    v_parada := coalesce(v_parada, _d ->> 'entrada');
  ELSE
    v_parada := v_lim;
  END IF;
  v_pa := array_position(_fluxo, _d ->> 'alvo');
  v_pp := array_position(_fluxo, v_parada);
  IF v_pa IS NULL OR v_pp IS NULL OR v_pa <= v_pp THEN
    RETURN _d;
  END IF;
  -- primeiraFalha = a 1a coluna depois do limite que NAO e o Reprovado (ele fica DENTRO do fluxo e e sempre livre: o selo nao pode dizer "Proxima: Reprovado"); NULL se nao houver
  SELECT f.col INTO v_pf
    FROM unnest(_fluxo) WITH ORDINALITY AS f(col, o)
   WHERE f.o > v_pl AND public._kanban_norm(f.col) <> 'reprovado'
   ORDER BY f.o
   LIMIT 1;
  v_out := _d || jsonb_build_object('alvo', v_parada, 'primeiraFalha', v_pf, 'faltando', coalesce(_lim -> 'faltam', '[]'::jsonb));
  IF NOT v_fixado THEN
    v_out := v_out || jsonb_build_object('resultado', v_parada);
  END IF;
  RETURN v_out;
END
$function$;

-- ======================================================================================================================================
-- ACL: nenhuma das 10 e chamada pelo navegador (invariante 9)
-- ======================================================================================================================================
REVOKE EXECUTE ON FUNCTION public._obrig_unidades() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_na_comprado() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_cfg(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_ativo(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_colunas_efetivas(uuid, boolean, text[]) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_exigidos(uuid, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_veredito(text[], jsonb, text[], boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_limite_puro(text[], jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_destino_ok(text[], text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_capar_derivacao(jsonb, text[], jsonb, jsonb) FROM PUBLIC, anon, authenticated;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.depois FROM (VALUES
      ('public._obrig_unidades()', '823fddb198294f5bbbc21665b22b400a', NULL::text),
      ('public._obrig_na_comprado()', 'f8d085ac9ba72105313e4b93fb5e6e65', NULL::text),
      ('public._obrig_cfg(uuid)', 'df5ae05718ffca52be1d7ab08ddea6fc', NULL::text),
      ('public._obrig_ativo(uuid)', '19efe57fbce83f6544594026159d8f62', '12afee7f227ea0580d529229b48c3385'),
      ('public._obrig_colunas_efetivas(uuid,boolean,text[])', 'aede07c7c6b55f91781241a76dbd19c4', 'ad46371ef69e69903aad4763288274fa'),
      ('public._obrig_exigidos(uuid,boolean,text)', '10c64ebd1f764576302ade6f60dbcd3a', '6bf13cddb7933cb35a820a1e04fb0680'),
      ('public._obrig_veredito(text[],jsonb,text[],boolean)', '8d3aea7ad9693b0d671a9e07fb5b2bb2', '5f5df9b1948b347bdc75b36f5031e89e'),
      ('public._obrig_limite_puro(text[],jsonb,jsonb,text)', '591681625550b2678a0a6b81657569c3', '87866bfbdd3b6007c4dccb8eb6a1b5a0'),
      ('public._obrig_destino_ok(text[],text,text)', 'ec4fe0f1cf288e6bd0eb99d880e32693', NULL::text),
      ('public._obrig_capar_derivacao(jsonb,text[],jsonb,jsonb)', '0fd865c8d577dd2a35b4d7738a6ec672', NULL::text)
    ) AS x(sig, depois, neutro) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'obrig994_pos: % nao existe', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig994_pos: % nao ficou no texto esperado (md5 %)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- atributos: volatilidade, DEFINER e search_path fixo (so as 4 que leem tabela sao DEFINER)
  IF EXISTS (SELECT 1 FROM (VALUES ('_obrig_unidades', 'i', false), ('_obrig_na_comprado', 'i', false), ('_obrig_cfg', 's', true), ('_obrig_ativo', 's', true), ('_obrig_colunas_efetivas', 's', true), ('_obrig_exigidos', 's', true), ('_obrig_veredito', 'i', false), ('_obrig_limite_puro', 'i', false), ('_obrig_destino_ok', 'i', false), ('_obrig_capar_derivacao', 'i', false)) AS a(nome, vol, definer)
              WHERE NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = a.nome
                                   AND p.provolatile = a.vol::"char" AND p.prosecdef = a.definer AND p.proconfig = ARRAY['search_path=public'])) THEN
    RAISE EXCEPTION 'obrig994_pos: volatilidade, SECURITY DEFINER ou search_path de uma das 10 nao ficou como esperado' USING ERRCODE = 'P0001';
  END IF;
  -- ACL: nenhuma das 10 com EXECUTE para PUBLIC, anon ou authenticated
  IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
              WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['_obrig_unidades', '_obrig_na_comprado', '_obrig_cfg', '_obrig_ativo', '_obrig_colunas_efetivas', '_obrig_exigidos', '_obrig_veredito', '_obrig_limite_puro', '_obrig_destino_ok', '_obrig_capar_derivacao'])
                AND x.privilege_type = 'EXECUTE' AND (x.grantee = 0 OR x.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated')))) THEN
    RAISE EXCEPTION 'obrig994_pos: alguma das 10 ficou com EXECUTE para PUBLIC, anon ou authenticated' USING ERRCODE = 'P0001';
  END IF;
  -- o inventario das unidades: toda condicao do catalogo e preenchida por alguma unidade e nenhuma unidade aponta para fora do catalogo
  -- as 4 chaves da 999600 (REF / SKU, Preco de custo, Cor base, Cor apelido) ficam fora desta conta: religar o freio (994000 -> 998600 -> 999500 -> 999600) reaplica esta migration com o catalogo JA de 43 chaves e as unidades ainda no texto de 39; a 999600 confere a cobertura completa ao refazer as unidades
  IF EXISTS (SELECT 1 FROM unnest(public._obrig_catalogo()) AS k(k)
              WHERE k.k <> ALL (ARRAY['ref_sku_definidos', 'preco_custo_calculado', 'cor_base_definida', 'cor_apelido_definida'])
                AND NOT EXISTS (SELECT 1 FROM jsonb_each(public._obrig_unidades()) AS u(key, value), jsonb_array_elements_text(u.value) AS c(c) WHERE c.c = k.k))
     OR EXISTS (SELECT 1 FROM jsonb_each(public._obrig_unidades()) AS u(key, value), jsonb_array_elements_text(u.value) AS c(c) WHERE NOT (c.c = ANY (public._obrig_catalogo()))) THEN
    RAISE EXCEPTION 'obrig994_pos: o inventario das unidades nao cobre o catalogo (ou aponta para chave fora dele)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
