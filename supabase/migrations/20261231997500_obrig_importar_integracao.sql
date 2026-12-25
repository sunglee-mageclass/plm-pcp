-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 5B do plano (decisao R7 do dono): a TRAVA tambem no Importar (modo "complementar") e na Integracao. Tudo vale so para a loja com a regra ligada (lista do super admin +
-- coluna escolhida: a mesma conta da funcao que diz se a regra esta ativa); sem isso a unica mudanca visivel e UMA chamada extra que devolve '{}'. Nao cria nada: so REDEFINE 3 RPCs que o navegador chama (o conferente vem da 995000).
-- O QUE FAZ (cada uma ganha a foto de ANTES do card, _obrig_antes, e a conferencia de DEPOIS, _obrig_depois, na mesma transacao: a recusa desfaz a chamada inteira):
--   * importar_modelo_linha - SO o ramo "complementar" (_alvo_id informado): a foto vem logo depois de conferir o alvo e antes do UPDATE; a conferencia vem logo antes do RETURN 'complementado'. TRAVA DURA (_obrig_depois(..., false), sem a regra 3,
--     R2/R7): a linha so grava se nenhum obrigatorio ficar vazio. O ramo que CRIA o card e o ramo "inalterado" (nome ja existe, sem alvo: nao grava nada) NAO mudam (C13: card novo nasce sem trava e fica fora do kanban).
--   * importar_produto_linha - vale para o produto que JA existe E JA tem card, venha o alvo por _alvo_id ou pelo NOME (a funcao tambem complementa o produto achado pelo nome): a foto vem depois de resolver o alvo e ANTES da 1a gravacao e de
--     _custo_fechado_barra; a conferencia e a ULTIMA instrucao antes do RETURN (depois das variantes, do card-espelho e do UPDATE de NCM/keywords/dimensoes/titulo/descricao). Trava dura (false). Produto novo e produto existente SEM card (o card nasce
--     nesta chamada) ficam com a lista vazia e passam (C13).
--     ORDEM DAS TRAVAS: produto -> card, a das RPCs de produto (995500). O texto de antes NAO travava o produto (os SELECT do alvo nao tinham FOR UPDATE; a 1a trava era o UPDATE do produto): agora o produto e travado (FOR UPDATE) ANTES de
--     _obrig_antes, que trava o card. Sem isso o Importar seguraria o card e esperaria o produto enquanto salvar_produto_acabado/importado segura o produto e espera o card (40P01).
--   * integracao_salvar - um lote de ate 50 produtos numa transacao so: a recusa e UMA, lista todos os cards, e nada do lote fica gravado. A foto de antes de TODOS vem depois das validacoes do lote (limite de 50, modelo_id presente e sem repeticao, rev
--     bem formado) e ANTES do FOR; so entra o card DESTA loja e so o item que de fato edita (campos = objeto com ao menos 1 chave; o item vazio e pulado sem lock; card de outra loja segue caindo no "Produto nao encontrado nesta loja." do laco, sem
--     ter sido travado nem fotografado). A ordem de trava (ORDER BY id) e a mesma do FOR (ORDER BY modelo_id). A conferencia (_obrig_depois COM a regra 3, o padrao: corrigir ou preencher um obrigatorio grava mesmo com outro vazio; ESVAZIAR um exigido e
--     recusado) e a ultima instrucao antes do RETURN, depois do bloco das Keywords. As recusas de hoje (P0409 conflito_versao, integracao_travado, integracao_sem_permissao, valor invalido) continuam vindo ANTES, de dentro do laco.
-- PRECO FIXO DO COMPRADO (C12, decisao D1 do coordenador): no banco vivo pa:/pi:preco_varejo_fixo e preco_atacado_fixo sao unidades do catalogo (a gravacao do preco entra na foto de depois), e o gravador do preco fixo ZERA o markup do mesmo canal
--   (pa:/pi:markup_varejo e markup_atacado, tambem unidades): sem tratamento, mudar so o preco de um comprado com OUTRO obrigatorio vazio seria recusado. Nestas 2 chamadas (importar_produto_linha e integracao_salvar) as 8 unidades NAO contam como
--   "outra mudanca" quando o produto continua com preco: antes da conferencia a foto de ANTES do card comprado recebe o valor de agora de cada chave (as 8 chaves do retrato; nada mais) SO quando a chave de PAR esta preenchida agora.
--   PRECO FIXO (o par e ele mesmo): trocar o valor do preco nao e "outra mudanca", mas ESVAZIAR um preco que tinha valor (valor de agora nulo) continua sendo mudanca e a conferencia recusa (esvaziar um exigido nunca passa). O Importar so esvazia
--   preco pelo sub-centavo (0 < x < 0,005: o gravador do preco grava 0,00, que o retrato le como vazio; coluna vazia/zero = nao mexer), e a Integracao tem o mesmo caminho: os dois ficam cobertos. MARKUP (o par e o preco fixo do MESMO canal, varejo com varejo e
--   atacado com atacado): so deixa de contar quando o markup ficou vazio e o preco fixo do canal ficou preenchido (foi o que o gravador fez ao fixar o preco: gravar so o preco sempre passa, plano :761). Markup que some sem preco fixo no lugar (sub-centavo,
--   ou markup 0 no Importar) segue contando: falha fechada. A condicao do preco continua julgada no estado FINAL (preencher um preco exigido vazio conta como preencher) e a gravacao do preco NAO foi reordenada. O bloco do rebase e IDENTICO nas 2 funcoes
--   (marcas "[obrig 5B rebase]" e "[obrig 5B rebase fim]"; um teste prende a igualdade e as chaves contra o catalogo). O conferente NAO muda (o md5 dele fica o da 995500): um
--   parametro novo exigiria trocar a ASSINATURA (a chamada de 2 argumentos ficaria ambigua entre as duas versoes) e 5 migrations, guardas e testes citam _obrig_depois(jsonb,boolean). O preco do card INTERNO (col:preco_venda) segue como o Sheet:
--   mudar so o preco com outro obrigatorio vazio e recusado (a excecao "so o preco passa" existe apenas na gravacao direta da lista do Planejamento).
-- ESCOPO: REF nao e unidade do catalogo (mudar so a REF passa); nome, peso e foto sao "outra mudanca" quando nao exigidos e cumpridos. Os gatilhos ADIADOS das variantes (trg_zz_integracao_trava_var, trg_zy_lacrado_var_depois) recusam no COMMIT,
--   depois do conferente; os imediatos (trava da Integracao no card e no produto, Lacrado do produto, preco, NCM) continuam vindo ANTES. O gatilho da trava direta (996000) NAO enxerga estas funcoes (rodam como dono): a trava aqui e so o antes/depois.
-- JANELA DO DEPLOY: banco ANTES do site. A recusa ja vale com o site antigo, que mostra a mensagem crua ate o site novo subir (a traducao e do site); so afeta a loja que ja tem obrigatorio ativo, o que depende da Config do site novo.
-- GUARDAS: cada uma das 3 so entra se o md5 vivo for o ANTES (o texto de 20261231140000 / 20261221170000 / 20261101190000) ou o DEPOIS (esta migration); a 995000 e a 995500 precisam estar aplicadas (o conferente em
--   _obrig_antes c26e4ef12d8d56088a11ee5490c6f2a8 e _obrig_depois baabe990ac6edee0740b6297526dae42, o texto da 995500); sobrecarga estranha das 3 recusa.
-- DEPENDE DE: 995000 + 995500. Nenhuma trava de tabela (so CREATE OR REPLACE): qualquer horario.
-- DEPLOY: banco ANTES do site; ordem da frente: ... 997000 -> 997500 -> 998000 ... SITE. As seguintes CITAM estas funcoes: nao desfazer sem desfazer antes as seguintes (LIFO).
-- VOLTA: supabase/rollback/20261231997500_obrig_importar_integracao_down.sql (devolve as 3 ao texto de ANTES; nao ha _down_drop porque nada novo e criado). Ela tem de sair ANTES do _down_drop da 995000 (que so apaga os helpers quando nenhuma
--   funcao os cita) e ANTES de qualquer volta que reaplique as migrations antigas dessas 3 funcoes (E1 140000, Fechamento 20261221170000, S3d 20261101190000: as guardas delas so aceitam o texto delas).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)
--       ANTES  368d278e7baa9601c468095f742cf357
--       DEPOIS 13d10465df78d1c2c180911f7e677d46
--   public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)
--       ANTES  93b5aab53b2761f38d888a66517218f0
--       DEPOIS 2f9cba23c715142a5dabceec885e49ed
--       ANTERIOR cd5288bfa53ea992d607d9986360b736   (versao anterior do DEPOIS, SO da copia local: a guarda a aceita para reaplicar por cima; nunca foi para producao)
--   public.integracao_salvar(jsonb,jsonb)
--       ANTES  0ffc0fa156efe213bf8fdcbb372dc52d
--       DEPOIS 8a53502c8f8d9c07de32a404940a0dcc
--       ANTERIOR 169cb141de2e3fdde08425c7a844dc94   (idem)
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
  IF to_regprocedure('public._obrig_antes(uuid[])') IS NULL OR to_regprocedure('public._obrig_depois(jsonb,boolean)') IS NULL OR to_regprocedure('public._obrig_retrato(uuid)') IS NULL THEN
    RAISE EXCEPTION 'obrig9975_dep: a 20261231995000_obrig_trava_rpcs precisa estar aplicada antes (o conferente nao existe)' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._obrig_antes(uuid[])')));
  IF v IS DISTINCT FROM 'c26e4ef12d8d56088a11ee5490c6f2a8' THEN
    RAISE EXCEPTION 'obrig9975_dep: _obrig_antes com texto inesperado (md5 %) - outra mudanca por cima; gere de novo', v USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._obrig_depois(jsonb,boolean)')));
  IF v IS DISTINCT FROM 'baabe990ac6edee0740b6297526dae42' THEN
    RAISE EXCEPTION 'obrig9975_dep: _obrig_depois com texto inesperado (md5 %) - a 20261231995500 precisa estar aplicada e nada por cima; gere de novo', v USING ERRCODE = 'P0001';
  END IF;
  -- uma assinatura so por nome
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'importar_modelo_linha') <> 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'importar_produto_linha') <> 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'integracao_salvar') <> 1 THEN
    RAISE EXCEPTION 'obrig9975_fn: as 3 RPCs nao existem exatamente com as assinaturas esperadas (ou ha sobrecarga estranha)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT x.sig, x.antes, x.depois, x.anterior FROM (VALUES
      ('public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)', '368d278e7baa9601c468095f742cf357', '13d10465df78d1c2c180911f7e677d46', '13d10465df78d1c2c180911f7e677d46'),
      ('public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)', '93b5aab53b2761f38d888a66517218f0', '2f9cba23c715142a5dabceec885e49ed', 'cd5288bfa53ea992d607d9986360b736'),
      ('public.integracao_salvar(jsonb,jsonb)', '0ffc0fa156efe213bf8fdcbb372dc52d', '8a53502c8f8d9c07de32a404940a0dcc', '169cb141de2e3fdde08425c7a844dc94')
    ) AS x(sig, antes, depois, anterior) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.anterior THEN
      RAISE EXCEPTION 'obrig9975_fn: % com texto inesperado (md5 %) - outra mudanca por cima; gere de novo a partir do texto vivo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)
CREATE OR REPLACE FUNCTION public.importar_modelo_linha(_cabecalho jsonb, _grades jsonb, _alvo_id uuid DEFAULT NULL::uuid, _criar_novo boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_id uuid;
  v_nome text;
  v_categoria uuid;
  v_sub1 uuid;
  v_sub2 uuid;
  v_colecao uuid;
  v_linha uuid;
  v_mes uuid;
  v_ano uuid;
  v_existe_id uuid;
  v_kw text;
  -- [importar fase B] campos de catalogo (chave ausente/vazia = MANTEM; no INSERT, ausente = NULL).
  v_ncm text;
  v_pa numeric;
  v_peso numeric;
  v_comp numeric;
  v_larg numeric;
  v_alt numeric;
  v_titulo text;
  v_desc text;
  v_obrig jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant — operação não permitida' USING errcode = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo Criação não habilitado para esta loja' USING errcode = '42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR importar.
  PERFORM public._seg_exige_pagina('importar');

  -- [importar duplicatas] alvo escolhido e "criar novo" sao excludentes.
  IF _alvo_id IS NOT NULL AND COALESCE(_criar_novo, false) THEN
    RAISE EXCEPTION 'import_alvo_invalido: modelo' USING errcode = 'P0001';
  END IF;

  v_nome := NULLIF(btrim(_cabecalho->>'nome'), '');
  IF v_nome IS NULL THEN RAISE EXCEPTION 'Informe o nome do modelo.' USING errcode = 'P0001'; END IF;

  v_categoria := NULLIF(_cabecalho->>'categoria_principal_id','')::uuid;
  v_sub1      := NULLIF(_cabecalho->>'subcategoria1_id','')::uuid;
  v_sub2      := NULLIF(_cabecalho->>'subcategoria2_id','')::uuid;
  v_colecao   := NULLIF(_cabecalho->>'colecao_id','')::uuid;
  v_linha     := NULLIF(_cabecalho->>'linha_id','')::uuid;
  v_mes       := NULLIF(_cabecalho->>'mes_id','')::uuid;
  v_ano       := NULLIF(_cabecalho->>'ano_id','')::uuid;
  v_kw        := NULLIF(btrim(_cabecalho->>'keywords'), '');
  v_ncm       := NULLIF(btrim(_cabecalho->>'ncm'), '');
  v_pa        := NULLIF(btrim(_cabecalho->>'preco_anterior'), '')::numeric;
  v_peso      := NULLIF(btrim(_cabecalho->>'peso_kg'), '')::numeric;
  v_comp      := NULLIF(btrim(_cabecalho->>'comprimento_cm'), '')::numeric;
  v_larg      := NULLIF(btrim(_cabecalho->>'largura_cm'), '')::numeric;
  v_alt       := NULLIF(btrim(_cabecalho->>'altura_cm'), '')::numeric;
  v_titulo    := NULLIF(btrim(_cabecalho->>'titulo_pagina'), '');
  v_desc      := NULLIF(btrim(_cabecalho->>'descricao_produto'), '');

  -- [importar duplicatas] no COMPLEMENTAR (_alvo_id) a categoria e opcional: celula vazia nao apaga.
  IF _alvo_id IS NULL AND v_categoria IS NULL THEN
    RAISE EXCEPTION 'Informe a categoria do modelo.' USING errcode = 'P0001';
  END IF;

  -- IDOR do cabeçalho: cada FK tem de ser da MESMA loja.
  IF v_categoria IS NOT NULL AND NOT EXISTS (SELECT 1 FROM categorias_produto c WHERE c.id = v_categoria AND c.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Categoria não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_sub1 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM subcategorias1_produto s WHERE s.id = v_sub1 AND s.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Subcategoria 1 não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_sub2 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM subcategorias2_produto s WHERE s.id = v_sub2 AND s.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Subcategoria 2 não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_colecao IS NOT NULL AND NOT EXISTS (SELECT 1 FROM colecoes cc WHERE cc.id = v_colecao AND cc.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Coleção não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_linha IS NOT NULL AND NOT EXISTS (SELECT 1 FROM linhas l WHERE l.id = v_linha AND l.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Linha não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_mes IS NOT NULL AND NOT EXISTS (SELECT 1 FROM meses m WHERE m.id = v_mes AND m.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Mês não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_ano IS NOT NULL AND NOT EXISTS (SELECT 1 FROM anos a WHERE a.id = v_ano AND a.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Ano não pertence à loja.' USING errcode = 'P0001';
  END IF;

  IF _alvo_id IS NOT NULL THEN
    -- [importar duplicatas] COMPLEMENTA o modelo escolhido: so interno e da loja (outra loja/origem/inexistente = mesma recusa).
    SELECT id INTO v_existe_id FROM modelos
      WHERE id = _alvo_id AND tenant_id = v_tenant AND origem = 'interno';
    IF v_existe_id IS NULL THEN
      RAISE EXCEPTION 'import_alvo_invalido: modelo' USING errcode = 'P0001';
    END IF;
    -- [obrig 5B] confere os campos obrigatorios do card complementado (so loja com a regra ligada): a foto de ANTES, ja travando a linha do card
    v_obrig := public._obrig_antes(ARRAY[v_existe_id]);
    -- So as chaves PRESENTES e NAO VAZIAS mudam (celula vazia nao apaga). O NOME NAO muda nunca no complementar (Ruling R3:
    -- o nome da planilha so vale ao CRIAR; o item existente mantem o seu). A grade NAO e reescrita e os insumos padrao da loja
    -- NAO sao reaplicados (o card ja existe). Sem GUC nova: o UPDATE passa pelos gatilhos normais de modelos (preco de venda/
    -- atacado exigem a permissao de preco do chamador - 42501 sobe como esta; trava da Integracao idem). So grava se algo
    -- de fato muda (evita subir o rev/updated_at a toa ao reimportar a mesma planilha).
    UPDATE modelos SET
      categoria_principal_id = COALESCE(v_categoria, categoria_principal_id),
      subcategoria1_id       = COALESCE(v_sub1, subcategoria1_id),
      subcategoria2_id       = COALESCE(v_sub2, subcategoria2_id),
      colecao_id             = COALESCE(v_colecao, colecao_id),
      subcolecao             = COALESCE(NULLIF(btrim(_cabecalho->>'subcolecao'), ''), subcolecao),
      semana                 = COALESCE(NULLIF(btrim(_cabecalho->>'semana'), ''), semana),
      mes_id                 = COALESCE(v_mes, mes_id),
      ano_id                 = COALESCE(v_ano, ano_id),
      linha_id               = COALESCE(v_linha, linha_id),
      preco_venda            = COALESCE(NULLIF(_cabecalho->>'preco_venda','')::numeric, preco_venda),
      preco_atacado          = COALESCE(NULLIF(_cabecalho->>'preco_atacado','')::numeric, preco_atacado),
      keywords               = COALESCE(v_kw, keywords),
      ncm                    = COALESCE(v_ncm, ncm),
      preco_anterior         = COALESCE(v_pa, preco_anterior),
      peso_kg                = COALESCE(v_peso, peso_kg),
      comprimento_cm         = COALESCE(v_comp, comprimento_cm),
      largura_cm             = COALESCE(v_larg, largura_cm),
      altura_cm              = COALESCE(v_alt, altura_cm),
      titulo_pagina          = COALESCE(v_titulo, titulo_pagina),
      descricao_produto      = COALESCE(v_desc, descricao_produto)
    WHERE id = v_existe_id AND tenant_id = v_tenant
      AND (categoria_principal_id, subcategoria1_id, subcategoria2_id, colecao_id, subcolecao, semana, mes_id, ano_id,
           linha_id, preco_venda, preco_atacado, keywords, ncm, preco_anterior, peso_kg, comprimento_cm, largura_cm, altura_cm,
           titulo_pagina, descricao_produto)
          IS DISTINCT FROM
          (COALESCE(v_categoria, categoria_principal_id), COALESCE(v_sub1, subcategoria1_id),
           COALESCE(v_sub2, subcategoria2_id), COALESCE(v_colecao, colecao_id),
           COALESCE(NULLIF(btrim(_cabecalho->>'subcolecao'), ''), subcolecao),
           COALESCE(NULLIF(btrim(_cabecalho->>'semana'), ''), semana),
           COALESCE(v_mes, mes_id), COALESCE(v_ano, ano_id), COALESCE(v_linha, linha_id),
           COALESCE(NULLIF(_cabecalho->>'preco_venda','')::numeric, preco_venda),
           COALESCE(NULLIF(_cabecalho->>'preco_atacado','')::numeric, preco_atacado),
           COALESCE(v_kw, keywords), COALESCE(v_ncm, ncm), COALESCE(v_pa, preco_anterior), COALESCE(v_peso, peso_kg),
           COALESCE(v_comp, comprimento_cm), COALESCE(v_larg, largura_cm), COALESCE(v_alt, altura_cm),
           COALESCE(v_titulo, titulo_pagina), COALESCE(v_desc, descricao_produto));
    -- [obrig 5B] trava DURA (R2/R7, sem a regra 3): a linha so grava se nenhum obrigatorio ficar vazio; a recusa desfaz a linha inteira
    PERFORM public._obrig_depois(v_obrig, false);
    RETURN jsonb_build_object('modelo_id', v_existe_id, 'acao', 'complementado');
  END IF;

  -- Sem alvo e sem "criar novo": so cria NOVOS - se ja existe modelo interno de mesmo nome, PULA (como antes).
  -- Com "criar novo" (decisao da pessoa) o INSERT vem mesmo com nome igual.
  IF NOT COALESCE(_criar_novo, false) THEN
    SELECT id INTO v_existe_id FROM modelos
      WHERE tenant_id = v_tenant AND origem = 'interno'
        AND public._import_nome_norm(nome) = public._import_nome_norm(v_nome)
      ORDER BY created_at LIMIT 1;
    IF v_existe_id IS NOT NULL THEN
      RETURN jsonb_build_object('modelo_id', v_existe_id, 'acao', 'inalterado');
    END IF;
  END IF;

  -- CRIAR o card (INSERT direto; origem interno; fica no Planejamento — ordem_criacao_enviada=false).
  INSERT INTO modelos (
    tenant_id, nome, origem, categoria_principal_id, subcategoria1_id, subcategoria2_id,
    colecao_id, subcolecao, semana, mes_id, ano_id, linha_id,
    preco_venda, preco_atacado, keywords,
    ncm, preco_anterior, peso_kg, comprimento_cm, largura_cm, altura_cm, titulo_pagina, descricao_produto
  ) VALUES (
    v_tenant, v_nome, 'interno', v_categoria, v_sub1, v_sub2,
    v_colecao, NULLIF(_cabecalho->>'subcolecao',''), NULLIF(_cabecalho->>'semana',''),
    v_mes, v_ano, v_linha,
    NULLIF(_cabecalho->>'preco_venda','')::numeric,
    NULLIF(_cabecalho->>'preco_atacado','')::numeric,
    v_kw,
    v_ncm, v_pa, v_peso, v_comp, v_larg, v_alt, v_titulo, v_desc
  ) RETURNING id INTO v_id;

  -- Grade (opcional): materializa em modelo_grades (variante 1 por padrao) pela gravacao UNICA [E1 T2]: total = soma dos tamanhos; so grava linha com peca;
  -- modo TAMANHOS, 'recusa' (linha da planilha cujo total nao fecha com os tamanhos = P0001 grade_nao_fecha; o card novo nao e criado). O resto do BOM o usuario
  -- monta no Desenvolvimento.
  IF jsonb_typeof(_grades) = 'array' THEN
    PERFORM public._e1_grade_gravar(v_id,
      (SELECT coalesce(jsonb_agg(jsonb_build_object(
                 'variante_numero', COALESCE((x.value ->> 'variante_numero')::int, 1),
                 'grade_total', x.value -> 'grade_total',
                 'grades', CASE WHEN jsonb_typeof(x.value -> 'grades') = 'object' THEN x.value -> 'grades' ELSE '{}'::jsonb END)
               ORDER BY x.ord), '[]'::jsonb)
         FROM jsonb_array_elements(_grades) WITH ORDINALITY AS x(value, ord)),
      NULL, 'recusa');
  END IF;

  -- [urg R2] insumos padrao da loja (P-306 B): o card interno criado pela importacao nasce com a lista da Config da Loja na
  -- secao Insumos (re-validada; nunca derruba a importacao - ver _insumos_padrao_aplicar).
  PERFORM public._insumos_padrao_aplicar(v_id);

  RETURN jsonb_build_object('modelo_id', v_id, 'acao', 'criado');
END $function$;

-- public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)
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

-- public.integracao_salvar(jsonb,jsonb)
CREATE OR REPLACE FUNCTION public.integracao_salvar(_itens jsonb, _keywords jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public._integracao_exige(true);
  v_itens jsonb := coalesce(_itens, '[]'::jsonb);
  v_chaves_ok text[] := ARRAY['nome', 'ref', 'preco_anterior', 'preco_venda', 'peso_kg', 'ncm', 'titulo_pagina',
                              'descricao_produto', 'comprimento_cm', 'largura_cm', 'altura_cm', 'fotos_modelo'];
  v_num text[] := ARRAY['preco_anterior', 'preco_venda', 'peso_kg', 'comprimento_cm', 'largura_cm', 'altura_cm'];
  m public.modelos%ROWTYPE;
  r record;
  v_c jsonb;
  v_g jsonb;
  v_k text;
  v_gate text;
  v_antes jsonb;
  v_depois jsonb;
  v_prod uuid;
  v_revs jsonb := '{}'::jsonb;
  v_n integer := 0;
  v_kw_atual text;
  v_kw_novo text;
  v_obrig jsonb;
BEGIN
  IF jsonb_typeof(v_itens) <> 'array' OR jsonb_array_length(v_itens) > 50 THEN
    RAISE EXCEPTION 'Envie no máximo 50 produtos por vez.' USING ERRCODE = 'P0001';
  END IF;
  -- ruling do controlador, revisão T5 #6 (Minor #6, mesmo padrão de integracao_marcar/revisão T3 Minor #3):
  -- modelo_id duplicado no payload tornaria o DISTINCT ON abaixo não-determinístico (2 conjuntos de campos
  -- diferentes pro mesmo produto — qual vale, e com qual rev checar?); recusa cedo, ANTES de qualquer lock.
  -- resíduos T7 #6 (T5 N3, ruling do controlador, mesmo fix da T3 C): (a) item SEM modelo_id ganha mensagem
  -- PRÓPRIA, ANTES do check de duplicata; (b) duplicata comparada por ::uuid (não texto cru), então um mesmo UUID
  -- em caixa alta/baixa conta como o mesmo produto.
  -- ruling do controlador, revisão T7 #11 (fix round 1, Minor 3, mesmo fix/mesma decisão documentada em
  -- integracao_marcar): recusa também um modelo_id não-string ou sem cara de uuid, ANTES do cast ::uuid abaixo
  -- (que doutra forma estouraria 22P02 cru). Formato aceito = o MESMO que o cast ::uuid do Postgres aceita (32 hex,
  -- com ou sem os hifens 8-4-4-4-12, opcionalmente entre chaves) — não só a grafia canônica com hifens, pra não
  -- recusar por engano um id válido só por formatação diferente da que o cast já tolera.
  -- ruling do controlador, revisão T7 #12 (fix round 2, re-review round 1 Minor 3, mesmo fix de integracao_marcar):
  -- \{? e \}? eram INDEPENDENTES — uma chave sozinha ("{<uuid>" ou "<uuid>}") passava o regex mas o ::uuid rejeita
  -- chaves desbalanceadas, deixando 22P02 cru alcançável. Fix: par ATÔMICO '^(\{H\}|H)$'.
  IF jsonb_array_length(v_itens) > 0
     AND (SELECT count(*) FILTER (WHERE jsonb_typeof(e.x -> 'modelo_id') IS DISTINCT FROM 'string'
                                       OR NOT (e.x ->> 'modelo_id' ~* '^(\{[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}|[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})$'))
            FROM jsonb_array_elements(v_itens) AS e(x)) > 0 THEN
    RAISE EXCEPTION 'Envie o modelo_id de cada produto.' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(v_itens) > 0 AND (SELECT count(*) FROM jsonb_array_elements(v_itens) AS e(x)) <>
     (SELECT count(DISTINCT (e.x ->> 'modelo_id')::uuid) FROM jsonb_array_elements(v_itens) AS e(x)) THEN
    RAISE EXCEPTION 'Produto repetido na lista — envie cada produto uma vez só.' USING ERRCODE = 'P0001';
  END IF;
  -- ruling do controlador, revisão T7 #12 (fix round 2, "same class" item ruled this round): (e.x->>'rev')::integer
  -- (linha do FOR abaixo) estourava 22P02 cru (string não-numérica/objeto) ou 22003 cru (fora do range de 32 bits)
  -- pra um rev malformado — mesmo padrão de integracao_salvar_config_api (T6 #6, m6): valida TIPO e RANGE ANTES de
  -- qualquer cast. rev É opcional (jsonb null = "nenhuma base enviada", conferido depois via IS DISTINCT FROM em
  -- m.rev — comportamento pré-existente, não mexido aqui); só um rev PRESENTE e NÃO-null passa pela validação.
  -- Fracionário (1.5) é pego por trunc(x) <> x — jsonb_typeof='number' e range OK não bastam (1.5 está no range
  -- mas ::integer estoura 22P02 no cast direto texto->integer que o FOR já fazia).
  IF (SELECT count(*) FILTER (WHERE jsonb_typeof(e.x -> 'rev') NOT IN ('null')
                                  AND (jsonb_typeof(e.x -> 'rev') <> 'number'
                                       OR (e.x -> 'rev')::text::numeric NOT BETWEEN -2147483648 AND 2147483647
                                       OR trunc((e.x -> 'rev')::text::numeric) <> (e.x -> 'rev')::text::numeric))
        FROM jsonb_array_elements(v_itens) AS e(x)
       WHERE e.x ? 'rev') > 0 THEN
    RAISE EXCEPTION 'A revisao (rev) precisa ser um numero inteiro.' USING ERRCODE = 'P0001';
  END IF;
  -- [obrig 5B] confere os campos obrigatorios dos cards do lote (so loja com a regra ligada): a foto de ANTES de todos, ja travando as linhas na ordem do id (a mesma do FOR abaixo). So entra card DESTA loja e so o item que de fato edita
  -- (campos: objeto com ao menos 1 chave; o item vazio e pulado sem lock); card de outra loja segue caindo no "Produto nao encontrado" do laco, sem ter sido travado nem fotografado.
  v_obrig := public._obrig_antes(ARRAY(
    SELECT m2.id FROM public.modelos m2
     WHERE m2.tenant_id = v_tenant
       AND m2.id IN (SELECT (e.x ->> 'modelo_id')::uuid FROM jsonb_array_elements(v_itens) AS e(x)
                      WHERE jsonb_typeof(e.x -> 'campos') = 'object' AND (e.x -> 'campos') <> '{}'::jsonb)
     ORDER BY m2.id));
  -- ruling do controlador, revisão T7 #13 (fix round 3, re-review round 2): um NÚMERO inteiro escrito com decimal
  -- (5.0, 1.50e1 que o jsonb grava como 15.0, 2147483647.0) passa na checagem ACIMA (tipo number, no range,
  -- trunc(x)=x) mas o FOR abaixo ainda fazia (e.x->>'rev')::integer — um cast TEXTO->integer direto, que o
  -- Postgres rejeita pra qualquer forma com ponto decimal (confirmado na cópia: "5.0"::integer estoura 22P02,
  -- mesmo sendo um valor íntegro). Fix: o FOR agora casta (e.x->>'rev')::numeric::integer — seguro porque a
  -- checagem ACIMA já garante um valor íntegro dentro do range de int32; ::numeric aceita a forma decimal e o
  -- ::integer seguinte arredonda sem erro (5.0 vira 5; a checagem anterior ja garante um valor integro, entao
  -- arredondar ou truncar dao o mesmo resultado aqui — ruling do controlador, G-migration fix 1 #G11: o comentario
  -- dizia "trunca", mas numeric::integer ARREDONDA, nao trunca — confirmado: 5.6::numeric::integer = 6, nao 5).
  FOR r IN
    SELECT DISTINCT ON ((e.x ->> 'modelo_id')::uuid) (e.x ->> 'modelo_id')::uuid AS modelo_id,
           (e.x ->> 'rev')::numeric::integer AS rev_base, coalesce(e.x -> 'campos', '{}'::jsonb) AS campos
      FROM jsonb_array_elements(v_itens) AS e(x)
     ORDER BY (e.x ->> 'modelo_id')::uuid
  LOOP
    v_c := r.campos;
    IF jsonb_typeof(v_c) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_c) AS k(k) WHERE k.k <> ALL(v_chaves_ok)) THEN
      RAISE EXCEPTION 'Campo desconhecido na gravação da Integração.' USING ERRCODE = 'P0001';
    END IF;
    -- ruling do controlador, revisão T5 #6 (Minor #6): item sem campo nenhum (campos: {}) é PULADO por inteiro —
    -- sem lock, sem checagem de rev, sem UPDATE, sem bump de rev, sem log — não é um "editar" de fato.
    IF NOT EXISTS (SELECT 1 FROM jsonb_object_keys(v_c)) THEN
      CONTINUE;
    END IF;
    SELECT * INTO m FROM public.modelos x WHERE x.id = r.modelo_id AND x.tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produto não encontrado nesta loja.' USING ERRCODE = 'P0001';
    END IF;
    IF m.rev IS DISTINCT FROM r.rev_base THEN
      RAISE EXCEPTION 'conflito_versao: o produto foi salvo por outra pessoa' USING ERRCODE = 'P0409';
    END IF;
    v_g := public._integracao_gates(r.modelo_id);
    IF v_g ->> 'estado' <> 'nao_integravel' THEN
      RAISE EXCEPTION 'integracao_travado: produto' USING ERRCODE = '42501';
    END IF;
    -- R2/V1/n5: a MESMA regra do card, campo a campo, reconferida no servidor (inclui módulo da origem)
    FOR v_k IN SELECT k.k FROM jsonb_object_keys(v_c) AS k(k) ORDER BY 1 LOOP
      -- decisão do dono 27/set 15h4x (G-migration fix 5): "Descrição" (= Metatag, mesmo texto) só edita quem
      -- tem o Planejamento, igual ao card — deixou de ser 'compartilhado' (Planejamento OU Dev antes da Explosão).
      v_gate := CASE v_k WHEN 'nome' THEN 'compartilhado'
                         WHEN 'fotos_modelo' THEN 'compartilhado' WHEN 'ref' THEN 'ref'
                         WHEN 'preco_venda' THEN 'preco' WHEN 'preco_anterior' THEN 'preco' ELSE 'planejamento' END;
      IF NOT coalesce((v_g -> v_gate ->> 'ok')::boolean, false) THEN
        RAISE EXCEPTION 'integracao_sem_permissao: %', v_k USING ERRCODE = '42501';
      END IF;
    END LOOP;
    IF v_c ? 'nome' AND nullif(btrim(coalesce(v_c ->> 'nome', '')), '') IS NULL THEN
      RAISE EXCEPTION 'O nome não pode ficar vazio.' USING ERRCODE = 'P0001';
    END IF;
    IF v_c ? 'ref' AND nullif(btrim(coalesce(v_c ->> 'ref', '')), '') IS NULL THEN
      RAISE EXCEPTION 'A REF não pode ficar vazia.' USING ERRCODE = 'P0001';
    END IF;
    -- ruling do controlador, revisão T5 #5 (Minor #5): recusa cedo, ANTES do UPDATE em modelos, um nome de comprado
    -- que a sincronização (fn_modelo_espelho_nome_ref) rejeitaria de qualquer forma no espelho (varchar(200)) —
    -- mensagem clara aqui em vez de deixar o gatilho estourar depois do UPDATE já ter mexido no card.
    IF v_c ? 'nome' AND coalesce(m.origem, 'interno') IN ('revenda', 'importado')
       AND length(btrim(v_c ->> 'nome')) > 200 THEN
      RAISE EXCEPTION 'Nome muito longo para o Produto % (máx. 200 caracteres).',
        CASE m.origem WHEN 'revenda' THEN 'Acabado' ELSE 'Importado' END USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_each(v_c) AS e(key, value) WHERE e.key = ANY(v_num)
                AND NOT CASE WHEN jsonb_typeof(e.value) = 'null' THEN true
                             WHEN jsonb_typeof(e.value) = 'number' THEN (e.value #>> '{}')::numeric >= 0
                             ELSE false END) THEN
      RAISE EXCEPTION 'Valor numérico inválido (use número maior ou igual a zero).' USING ERRCODE = 'P0001';
    END IF;
    -- ruling do controlador, G-migration fix 1 #G3 (A-M6 + B-M4), estendido no G-migration fix 2 #H2 (A + B-DM-2):
    -- numero fora da escala da coluna (ex.: peso_kg 1e20 em numeric(10,3)) tem que RAISE P0001 em PT ANTES do
    -- UPDATE — nunca 22003 cru. Checagem INLINE (sem função nova, pra não mexer na contagem/ACL #9 da suíte 7): a
    -- parte inteira de um numeric(p,s) tem no máximo (p - s) dígitos — abs(valor arredondado na escala) <
    -- 10^(p - s) cabe; senão estoura ao gravar. #H2: o G3 cobria peso/medidas/preco_anterior mas esquecia
    -- 'preco_venda' — no COMPRADO (revenda/importado) esse valor vai para produtos_acabados/importados.
    -- preco_varejo_fixo numeric(12,2) pelos wrappers (salvar_precos_fixo_produto_*, mais abaixo nesta função),
    -- então 1e20 ainda estourava 22003 cru sem essa entrada na lista. modelos.preco_venda (caminho INTERNO) não
    -- tem escala fixa — a mesma faixa de negócio (10^10) é aplicada por uniformidade/defesa, sem regressão real
    -- (nenhum preço de negócio chega perto disso).
    IF EXISTS (SELECT 1 FROM jsonb_each(v_c) AS e(key, value)
                WHERE jsonb_typeof(e.value) = 'number'
                  AND ((e.key = 'peso_kg' AND abs(round((e.value #>> '{}')::numeric, 3)) >= 10.0 ^ (10 - 3))
                    OR (e.key IN ('comprimento_cm', 'largura_cm', 'altura_cm')
                        AND abs(round((e.value #>> '{}')::numeric, 2)) >= 10.0 ^ (10 - 2))
                    OR (e.key IN ('preco_anterior', 'preco_venda')
                        AND abs(round((e.value #>> '{}')::numeric, 2)) >= 10.0 ^ (12 - 2)))) THEN
      RAISE EXCEPTION 'Valor numérico fora da faixa permitida para este campo.' USING ERRCODE = 'P0001';
    END IF;
    IF v_c ? 'fotos_modelo' THEN
      -- mesma regra do retrato (_integracao_retrato_core, Minor #6/nota 7): elemento nao-texto/NULL, segmento
      -- '.'/'..'/vazio ou prefixo de outra loja — tudo vira P0001 aqui (antes so o prefixo era conferido:
      -- starts_with(NULL,...) = NULL, entao o EXISTS antigo deixava passar um elemento NULL gravado no array).
      IF jsonb_typeof(v_c -> 'fotos_modelo') <> 'array'
         OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_c -> 'fotos_modelo') AS p(x)
                     WHERE jsonb_typeof(p.x) IS DISTINCT FROM 'string'
                        OR NOT starts_with(p.x #>> '{}', v_tenant::text || '/')
                        OR EXISTS (SELECT 1 FROM unnest(string_to_array(p.x #>> '{}', '/')) AS seg(s) WHERE seg.s IN ('', '.', '..'))) THEN
        RAISE EXCEPTION 'Foto inválida (de outra loja).' USING ERRCODE = 'P0001';
      END IF;
    END IF;
    v_antes := to_jsonb(m);
    UPDATE public.modelos SET
      nome = CASE WHEN v_c ? 'nome' THEN btrim(v_c ->> 'nome') ELSE nome END,
      ref = CASE WHEN v_c ? 'ref' THEN btrim(v_c ->> 'ref') ELSE ref END,
      preco_anterior = CASE WHEN v_c ? 'preco_anterior' THEN (v_c ->> 'preco_anterior')::numeric ELSE preco_anterior END,
      preco_venda = CASE WHEN v_c ? 'preco_venda' AND coalesce(m.origem, 'interno') NOT IN ('revenda', 'importado')
                         THEN (v_c ->> 'preco_venda')::numeric ELSE preco_venda END,
      peso_kg = CASE WHEN v_c ? 'peso_kg' THEN (v_c ->> 'peso_kg')::numeric ELSE peso_kg END,
      ncm = CASE WHEN v_c ? 'ncm' THEN nullif(btrim(coalesce(v_c ->> 'ncm', '')), '') ELSE ncm END,
      titulo_pagina = CASE WHEN v_c ? 'titulo_pagina' THEN nullif(btrim(coalesce(v_c ->> 'titulo_pagina', '')), '') ELSE titulo_pagina END,
      descricao_produto = CASE WHEN v_c ? 'descricao_produto' THEN nullif(btrim(coalesce(v_c ->> 'descricao_produto', '')), '') ELSE descricao_produto END,
      comprimento_cm = CASE WHEN v_c ? 'comprimento_cm' THEN (v_c ->> 'comprimento_cm')::numeric ELSE comprimento_cm END,
      largura_cm = CASE WHEN v_c ? 'largura_cm' THEN (v_c ->> 'largura_cm')::numeric ELSE largura_cm END,
      altura_cm = CASE WHEN v_c ? 'altura_cm' THEN (v_c ->> 'altura_cm')::numeric ELSE altura_cm END,
      fotos_modelo = CASE WHEN v_c ? 'fotos_modelo'
                          THEN ARRAY(SELECT p.x FROM jsonb_array_elements_text(v_c -> 'fotos_modelo') AS p(x)) ELSE fotos_modelo END
    WHERE id = r.modelo_id;
    -- preço de venda do COMPRADO = preço FIXO pelo gravador de cada origem (os WRAPPERS — R4; V1: sem checagem nova neles)
    IF v_c ? 'preco_venda' AND m.origem IN ('revenda', 'importado') THEN
      IF m.origem = 'revenda' THEN
        SELECT pa.id INTO v_prod FROM public.produtos_acabados pa WHERE pa.modelo_id = r.modelo_id;
        IF v_prod IS NULL THEN
          RAISE EXCEPTION 'Produto de revenda sem cadastro no Produto Acabado.' USING ERRCODE = 'P0001';
        END IF;
        -- [seg s3d] (C-20) o _core direto: a Integracao ja confere integracao + pagina + secao de preco (_integracao_gates).
        PERFORM public._salvar_precos_fixo_produto_acabado_core(v_prod, false, NULL, true, (v_c ->> 'preco_venda')::numeric);
      ELSE
        SELECT pi.id INTO v_prod FROM public.produtos_importados pi WHERE pi.modelo_id = r.modelo_id;
        IF v_prod IS NULL THEN
          RAISE EXCEPTION 'Produto importado sem cadastro no Produto Importado.' USING ERRCODE = 'P0001';
        END IF;
        -- [seg s3d] (C-20) o _core direto, com o mesmo teste de modulo que o wrapper fazia.
        IF NOT public.tenant_module_enabled('produto_importado') THEN
          RAISE EXCEPTION 'Módulo Produto Importado não habilitado para esta loja' USING ERRCODE = '42501';
        END IF;
        PERFORM public._salvar_precos_fixo_produto_importado_core(v_prod, false, NULL, true, (v_c ->> 'preco_venda')::numeric);
      END IF;
    END IF;
    SELECT to_jsonb(x) INTO v_depois FROM public.modelos x WHERE x.id = r.modelo_id;
    PERFORM public._integracao_logar(v_tenant, 'editar', r.modelo_id, jsonb_build_object('campos',
      (SELECT jsonb_object_agg(k.k, jsonb_build_object('antes', v_antes -> k.k, 'depois', v_depois -> k.k))
         FROM jsonb_object_keys(v_c) AS k(k))), NULL);
    v_revs := v_revs || jsonb_build_object(r.modelo_id::text, (v_depois ->> 'rev')::integer);
    v_n := v_n + 1;
  END LOOP;

  IF _keywords IS NOT NULL THEN
    -- R5: SÓ a coluna keywords, com conferência do valor carregado (nunca o upsert da linha da Config)
    IF NOT (public.is_tenant_admin() OR public.is_super_admin()) THEN
      RAISE EXCEPTION 'integracao_sem_permissao: keywords' USING ERRCODE = '42501';
    END IF;
    SELECT tc.keywords INTO v_kw_atual FROM public.tenant_config tc WHERE tc.tenant_id = v_tenant FOR UPDATE;
    IF coalesce(v_kw_atual, '') IS DISTINCT FROM coalesce(_keywords ->> 'esperado', '') THEN
      RAISE EXCEPTION 'keywords_mudou: as keywords da loja mudaram' USING ERRCODE = 'P0409';
    END IF;
    v_kw_novo := nullif(btrim(coalesce(_keywords ->> 'valor', '')), '');
    UPDATE public.tenant_config SET keywords = v_kw_novo WHERE tenant_id = v_tenant;
    PERFORM public._integracao_logar(v_tenant, 'editar', NULL,
      jsonb_build_object('keywords', jsonb_build_object('antes', v_kw_atual, 'depois', v_kw_novo)), NULL);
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
  -- [obrig 5B] a conferencia do lote INTEIRO (uma recusa, todos os cards; nada do lote fica gravado): com a regra 3 - corrigir ou preencher um obrigatorio grava mesmo com outro vazio
  PERFORM public._obrig_depois(v_obrig);
  RETURN jsonb_build_object('salvos', v_n, 'revs', v_revs);
END
$function$;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)', '368d278e7baa9601c468095f742cf357', '13d10465df78d1c2c180911f7e677d46'),
      ('public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)', '93b5aab53b2761f38d888a66517218f0', '2f9cba23c715142a5dabceec885e49ed'),
      ('public.integracao_salvar(jsonb,jsonb)', '0ffc0fa156efe213bf8fdcbb372dc52d', '8a53502c8f8d9c07de32a404940a0dcc')
    ) AS x(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig9975_pos: % nao ficou no texto esperado (md5 %)', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    -- a ACL nao muda (CREATE OR REPLACE): so o navegador autenticado chama
    IF NOT has_function_privilege('authenticated', r.sig, 'EXECUTE') OR has_function_privilege('anon', r.sig, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure(r.sig) AND a.privilege_type = 'EXECUTE' AND a.grantee = 0) THEN
      RAISE EXCEPTION 'obrig9975_pos: a ACL de % mudou', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- cada uma cita a foto de antes e a conferencia exatamente uma vez
  IF EXISTS (SELECT 1 FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('importar_modelo_linha', 'importar_produto_linha', 'integracao_salvar')
                AND ((length(p.prosrc) - length(replace(p.prosrc, 'public._obrig_antes(', ''))) <> length('public._obrig_antes(')
                  OR (length(p.prosrc) - length(replace(p.prosrc, 'public._obrig_depois(', ''))) <> length('public._obrig_depois('))) THEN
    RAISE EXCEPTION 'obrig9975_pos: o antes e o depois do conferente nao entraram exatamente uma vez em cada RPC' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
