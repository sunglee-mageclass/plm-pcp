-- Integracao pai por cor, T2 (BANCO): o RETRATO v=6 com a linha PAI por cor + a falta "sem SKU ate a cor" + integracao_marcar + _integracao_exemplo. Spec:
-- docs/superpowers/specs/2026-12-16-integracao-pai-por-cor-design.md; plano: docs/superpowers/plans/2026-12-16-integracao-pai-por-cor.md (T2).
-- GERADO por .superpowers/sdd/2026-12-16-integracao-pai-por-cor/mig/gen_2.py (troca de texto EXATA sobre o texto vivo, ancora 1x); nunca editar a mao.
--
-- O QUE FAZ (3 CREATE OR REPLACE; nenhum objeto novo - o schema e o helper sao da 20261231300000; ainda NADA le as linhas pai fora destas 3 funcoes: a 320000 muda as leituras da API):
--   1) public._integracao_retrato_core(uuid,text[],jsonb): marcador v=5 -> v=6. Cada COR do produto ganha, ANTES das suas filhas (variante x tamanho), 1 linha tipo 'pai' (ordem continua - o pai conta:
--      produto 0 . pai A 1 . A x t1 2 . A x t2 3 . pai B 4 . ...; variante_key da cor; tamanho_key NULL; fotos []). Valores do pai: nome/titulo/cor_base/cor_apelido = os da sublinha SEM tamanho;
--      ref_sku = o SKU da cor = _sku_resolver com o Formato do SKU SEM a parte `tamanho` (_sku_config_sem_tamanho; regra do dono 16/dez: o Formato completo menos so o tamanho); tamanho NULL;
--      foto e aviamentos NAO entram na linha pai (o site copia aviamentos da linha do produto); o resto herda do produto. A cor/sigla do pai vem das MESMAS 3 origens que _skus_calc_ref_tipo
--      usa (interno: Tecido 1; revenda; importado), lidas UMA vez antes do loop. O retorno ganha 'pais' (irma de 'meta'): [{variante_key, variante_ordem, cor_nome, apelido_nome, sku_cor, nome,
--      titulo}] por cor (a tela Integracao le o "hoje" por ali). Produto sem variantes: nenhuma linha pai, pais = []. FALTA nova (decisao A do dono, SO com ref_sku marcado): "<N> cor(es) sem
--      SKU ate a cor (ex.: <1a cor>)" quando o SKU do pai nao se calcula - loja sem Formato do SKU (partes NULL/[]), cor sem sigla, variante sem cor. Sem REF o pai fica so com a sigla da cor
--      (a falta REF do produto ja barra; nenhum ramo especial). A8: o loop ordena por variante_ordem, variante_key, tamanho_ordem, tamanho_key (empate de ordem entre 2 cores nao intercala).
--   2) public.integracao_marcar(jsonb): o INSERT em integracao_linhas grava variante_key/tamanho_key (produto NULL/NULL; pai variante_key; variante variante_key + tamanho_key); o Log 'integrar'
--      passa a gravar 'sublinhas' = so as linhas variante e 'pais' = as linhas pai. Nada mais muda.
--   3) public._integracao_exemplo(text[],integer) (IMMUTABLE, INVOKER): por produto do modo teste, produto + 1 pai ('<nome> Cor Exemplo', REF-COR) + P + M; as 3 linhas levam a MESMA variante_key
--      (md5('exemplo-pai-N')::uuid, estavel) NO NIVEL DA LINHA e as filhas levam tamanho_key P/M.
-- ACL, atributos (DEFINER/INVOKER, volatilidade, search_path, dono) das 3 funcoes NAO mudam (CREATE OR REPLACE preserva; a pos-condicao compara com o retrato de antes).
-- GUARDA (idempotente: aplicar de novo e no-op): a T1 aplicada (colunas variante_key/tamanho_key, CHECK de 3 valores, indice, helper no md5 DEPOIS) = paicor2_t1; as 6 dependencias no md5 completo
--   = paicor2_dep; as 3 funcoes no ANTES ou no DEPOIS = paicor2_fn. Outra coisa = P0001 e nada muda.
-- TRAVAS: so catalogo (CREATE OR REPLACE FUNCTION); nenhuma trava de tabela, nada em auth/storage/realtime. Pode rodar a qualquer hora (o horario calmo e da 300000, que faz DDL em integracao_linhas).
-- DEPLOY: banco ANTES do site, no kit conjunto do Deploy A (... pai-cor 300000 -> 310000 -> 320000 -> SITE ...). Janela conhecida: produto marcado Integravel entre o banco e o site ganha pais e a API
--   VELHA responde 500 so para esse produto - publicar o site logo apos.
-- VOLTA (LIFO): 20261231320000_down -> 20261231310000_integracao_pai_cor_retrato_down (APAGA as linhas tipo 'pai' e devolve os 3 textos de antes; a variante_key/tamanho_key das filhas ficam, coluna
--   inerte) -> 20261231300000_integracao_pai_cor_schema_down. Integravel marcado depois desta ida e voltado pelo _down fica com retrato v=6 SEM linhas pai (a API velha o entrega como hoje); marcar de novo refaz.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._integracao_retrato_core(uuid,text[],jsonb)
--     ANTES  6727ce082fb10711c43c146589c19b47
--     DEPOIS 73cc7ed78c9d31b691cda8d46c58281b
--   public.integracao_marcar(jsonb)
--     ANTES  da016da49706117fce6e5fdfa715a293
--     DEPOIS cef15b541c4ebc10055911f4b9bfd079
--   public._integracao_exemplo(text[],integer)
--     ANTES  31cfcae703023ea37125fec08a712280
--     DEPOIS 07f7da73cd4286fad428948fba3a6399
--   T1 (20261231300000): helper public._sku_config_sem_tamanho(jsonb) DEPOIS 4646501ad93c70b32e4d91c20fdabe7b; CHECK integracao_linhas_tipo_chk de 3 valores; indice integracao_linhas_pai_unico
--   dependencias (md5 completo; nenhuma muda aqui): public._integracao_valores(integracao_linhas,text[],text[]) 8548d443dd5cd65e6623f67c67bf945d; public._integracao_nome_sublinha(text,text,text,text,text) 9fdfb0472cce4118f17bbda459122ecc; public._integracao_titulo_sublinha(text,text,text,text) a847a61f50f4b72608aa10edaa7ac0c9; public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb) 390596838baf5a8855bb44a5146246a7; public._sku_variante_key(uuid,uuid) c82de176f859ac0d9c2651c3ae741d3c; public._skus_calc_ref_tipo(uuid,text,text) ff2e575909f83fc0355fe20a049fd906
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  -- a T1 (20261231300000): colunas, CHECK de 3 valores, indice do pai, helper no md5 DEPOIS
  IF (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = to_regclass('public.integracao_linhas') AND a.attname IN ('variante_key', 'tamanho_key') AND NOT a.attisdropped) <> 2 THEN
    RAISE EXCEPTION 'paicor2_t1: aplique antes a 20261231300000_integracao_pai_cor_schema (colunas variante_key/tamanho_key ausentes)' USING ERRCODE = 'P0001';
  END IF;
  SELECT pg_get_constraintdef(c.oid) INTO v FROM pg_constraint c WHERE c.conrelid = to_regclass('public.integracao_linhas') AND c.conname = 'integracao_linhas_tipo_chk';
  IF v IS DISTINCT FROM 'CHECK ((tipo = ANY (ARRAY[''produto''::text, ''pai''::text, ''variante''::text])))' THEN
    RAISE EXCEPTION 'paicor2_t1: CHECK integracao_linhas_tipo_chk sem o tipo pai (%) - aplique antes a 20261231300000_integracao_pai_cor_schema', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.integracao_linhas_pai_unico') IS NULL THEN
    RAISE EXCEPTION 'paicor2_t1: indice integracao_linhas_pai_unico ausente - aplique antes a 20261231300000_integracao_pai_cor_schema' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._sku_config_sem_tamanho(jsonb)')));
  IF v IS DISTINCT FROM '4646501ad93c70b32e4d91c20fdabe7b' THEN
    RAISE EXCEPTION 'paicor2_t1: helper public._sku_config_sem_tamanho(jsonb) ausente ou com outro texto (md5 %) - aplique antes a 20261231300000_integracao_pai_cor_schema', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  -- dependencias (md5 COMPLETO): nenhuma muda aqui; se outra frente mexeu, o pai calcularia sobre outra regra
  FOR r IN SELECT * FROM (VALUES
      ('public._integracao_valores(integracao_linhas,text[],text[])', '8548d443dd5cd65e6623f67c67bf945d'),
      ('public._integracao_nome_sublinha(text,text,text,text,text)', '9fdfb0472cce4118f17bbda459122ecc'),
      ('public._integracao_titulo_sublinha(text,text,text,text)', 'a847a61f50f4b72608aa10edaa7ac0c9'),
      ('public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb)', '390596838baf5a8855bb44a5146246a7'),
      ('public._sku_variante_key(uuid,uuid)', 'c82de176f859ac0d9c2651c3ae741d3c'),
      ('public._skus_calc_ref_tipo(uuid,text,text)', 'ff2e575909f83fc0355fe20a049fd906')
    ) AS f(sig, esperado) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.esperado THEN
      RAISE EXCEPTION 'paicor2_dep: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 3 funcoes redefinidas: ANTES ou DEPOIS (idempotente)
  FOR r IN SELECT * FROM (VALUES
      ('public._integracao_retrato_core(uuid,text[],jsonb)', '6727ce082fb10711c43c146589c19b47', '73cc7ed78c9d31b691cda8d46c58281b'),
      ('public.integracao_marcar(jsonb)', 'da016da49706117fce6e5fdfa715a293', 'cef15b541c4ebc10055911f4b9bfd079'),
      ('public._integracao_exemplo(text[],integer)', '31cfcae703023ea37125fec08a712280', '07f7da73cd4286fad428948fba3a6399')
    ) AS f(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'paicor2_fn: % com texto inesperado (md5 %) - nao sobrescrevo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- ACL/atributos de antes (a pos-condicao prova que nao mudaram)
  PERFORM set_config('app.paicor2_antes', (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text, ';' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.oid = ANY (ARRAY[to_regprocedure('public._integracao_retrato_core(uuid,text[],jsonb)'), to_regprocedure('public.integracao_marcar(jsonb)'), to_regprocedure('public._integracao_exemplo(text[],integer)')])), true);
END
$guarda$;

-- ======================================================================================================================================
-- 1) AS 3 FUNCOES
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._integracao_retrato_core(_modelo_id uuid, _campos text[], _custo jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  m public.modelos%ROWTYPE;
  v_campos text[];
  v_rot jsonb := public._integracao_rotulos();
  v_kw text;
  v_loja_nome text;
  v_tipo text;
  v_custo numeric;
  v_titulo_auto text;
  v_preco_venda_efetivo numeric;
  v_preco_anterior_auto numeric;
  c text;
  v_val jsonb;
  v_prod jsonb := '{}'::jsonb;
  v_fotos text[] := '{}'::text[];
  v_linhas jsonb := '[]'::jsonb;
  v_meta jsonb := '[]'::jsonb;
  v_faltas jsonb := '[]'::jsonb;
  v_n integer := 0;
  v_sem_sku integer := 0;
  v_ex_sku text;
  v_sku_desat integer := 0;  -- medios R14 sku #3: SKU gravado (nao manual) diferente do previsto
  v_ex_desat text;
  v_sem_cor integer := 0;
  v_sem_tam integer := 0;
  v_tam text;
  v_linha jsonb;
  v_chaves uuid[];
  s record;
  v_skucfg jsonb;
  v_modo text;
  v_extras jsonb;  -- [i3 v1] Coleção / Categoria do Tecido Principal / Linha
  -- [pai-cor v1] linha PAI por cor (T2): uma por variante_key, ANTES das filhas da cor
  v_vk_atual uuid;
  v_pais jsonb := '[]'::jsonb;  -- {variante_key, variante_ordem, cor_nome, apelido_nome, sku_cor, nome, titulo} por cor (irma de meta; a tela le o "hoje" por aqui)
  v_skus_cor jsonb := '{}'::jsonb;  -- variante_key -> resultado de _sku_resolver com o Formato SEM o tamanho
  v_skucfg2 jsonb;
  v_pai jsonb;
  v_res jsonb;
  v_sku_cor text;
  v_pai_nome text;
  v_pai_titulo text;
  v_sem_skucor integer := 0;
  v_ex_skucor text;
BEGIN
  SELECT * INTO m FROM public.modelos WHERE id = _modelo_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  -- só chaves conhecidas, na ORDEM FIXA do layout (P-60 B)
  v_campos := ARRAY(SELECT u.x FROM unnest(public._integracao_layout()) WITH ORDINALITY AS u(x, n)
                     WHERE u.x = ANY(coalesce(_campos, '{}'::text[])) ORDER BY u.n);
  SELECT tc.keywords, tc.sku_config INTO v_kw, v_skucfg FROM public.tenant_config tc WHERE tc.tenant_id = m.tenant_id;
  -- Cor no nome da sublinha (P-126): Cor base | Apelido da loja (a escolha do Formato do SKU, senão derivada das partes)
  v_modo := public._integracao_cor_no_nome(v_skucfg);
  -- [i3 v1] Release I3: os 3 NÃO obrigatórios vêm de UMA leitura (_integracao_extras — a mesma fonte do reprocesso da
  -- 20261030120000), só quando algum deles está marcado.
  IF v_campos && public._integracao_opcionais() THEN
    v_extras := public._integracao_extras(m.id);
  END IF;
  v_tipo := coalesce(m.tamanho_tipo, 'letra');
  v_custo := CASE WHEN coalesce((_custo ->> 'confirmado')::boolean, false) THEN (_custo ->> 'real')::numeric
                  ELSE (_custo ->> 'previsto')::numeric END;
  -- ruling do controlador, G-migration fix 1 #G1 (A-I1 + B-I-1): titulo_pagina/preco_anterior NULL = automatico
  -- (contrato da coluna, 20261005100000:760/:766) — o retrato NUNCA le cru (senão TODO produto nasce com falta,
  -- 272/272 na copia). [preco-versao v1] Titulo e Preco anterior automaticos = _modelo_automaticos (abaixo): v2+ = da
  -- VERSAO ANTERIOR (titulo herdado, recursivo; preco de venda GRAVADO > 0 da anterior, senao vazio = falta); v1/orfa =
  -- titulo calculado do nome + loja e o proprio preco_venda. v_loja_nome/v_preco_venda_efetivo ficaram sem uso (diff minimo).
  SELECT t.nome INTO v_loja_nome FROM public.tenants t WHERE t.id = m.tenant_id;
  -- [preco-versao v1] P-146/P-155 B/P-158: automáticos pela VERSÃO ANTERIOR (_modelo_automaticos)
  SELECT a.titulo_auto, a.preco_auto INTO v_titulo_auto, v_preco_anterior_auto FROM public._modelo_automaticos(m.id) a;
  -- [preco-versao v1] sem uso desde a 20261018100000 (o Preco anterior automatico vem de _modelo_automaticos acima).
  v_preco_venda_efetivo := m.preco_venda;

  -- linha do PRODUTO
  FOREACH c IN ARRAY v_campos LOOP
    CONTINUE WHEN c = 'foto';
    CONTINUE WHEN c = 'aviamentos';  -- [tecav v1] array, tratado a parte (so no produto)
    IF c IN ('cor_base', 'cor_apelido', 'tamanho') THEN
      v_prod := v_prod || jsonb_build_object(c, NULL::text);  -- "só variante": vazia na linha do produto
      CONTINUE;
    END IF;
    v_val := CASE c
      WHEN 'nome' THEN to_jsonb(nullif(btrim(m.nome), ''))
      WHEN 'ref_sku' THEN to_jsonb(nullif(btrim(coalesce(m.ref, '')), ''))
      WHEN 'preco_anterior' THEN to_jsonb(public._integracao_num(coalesce(m.preco_anterior, v_preco_anterior_auto), 2))
      WHEN 'preco_venda' THEN to_jsonb(public._integracao_num(m.preco_venda, 2))
      WHEN 'peso' THEN to_jsonb(public._integracao_num(m.peso_kg, 3))
      WHEN 'ncm' THEN to_jsonb(nullif(btrim(coalesce(m.ncm, '')), ''))
      WHEN 'preco_custo' THEN to_jsonb(public._integracao_num(v_custo, 2))
      WHEN 'titulo' THEN to_jsonb(coalesce(nullif(btrim(coalesce(m.titulo_pagina, '')), ''), v_titulo_auto))
      WHEN 'descricao' THEN to_jsonb(nullif(btrim(coalesce(m.descricao_produto, '')), ''))
      WHEN 'keywords' THEN to_jsonb(coalesce(nullif(btrim(coalesce(m.keywords, '')), ''), nullif(btrim(coalesce(v_kw, '')), ''))) -- keywords por produto (T2): o proprio do produto; vazio/so espacos = herda o padrao da loja AO VIVO (as sublinhas herdam o do produto)
      WHEN 'metatag' THEN to_jsonb(nullif(btrim(coalesce(m.descricao_produto, '')), ''))
      WHEN 'comprimento' THEN to_jsonb(public._integracao_num(m.comprimento_cm, NULL))
      WHEN 'largura' THEN to_jsonb(public._integracao_num(m.largura_cm, NULL))
      WHEN 'altura' THEN to_jsonb(public._integracao_num(m.altura_cm, NULL))
      WHEN 'colecao' THEN to_jsonb(v_extras ->> 'colecao')  -- [i3 v1]
      WHEN 'categoria_tecido' THEN to_jsonb(v_extras ->> 'categoria_tecido')  -- [i3 v1]
      WHEN 'linha' THEN to_jsonb(v_extras ->> 'linha')  -- [i3 v1]
      WHEN 'subcategoria_tecido' THEN to_jsonb(v_extras ->> 'subcategoria_tecido')  -- [tecav v1]
    END;
    v_prod := v_prod || jsonb_build_object(c, coalesce(v_val, 'null'::jsonb));
    -- [i3 v1] os NÃO obrigatórios (Coleção / Categoria do Tecido Principal / Linha) vazios NÃO são falta (P-219 A); as
    -- sublinhas herdam o valor do produto (ELSE v_prod -> c, abaixo).
    IF v_val IS NULL AND NOT (c = ANY(public._integracao_opcionais())) THEN
      v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', c, 'texto',
        CASE c WHEN 'ref_sku' THEN 'REF' WHEN 'preco_custo' THEN 'Preço de custo (o estimado não conta)'
               ELSE v_rot ->> c END));
    END IF;
  END LOOP;

  -- [tecav v1] aviamentos: array jsonb SO na linha do produto (nunca nas sublinhas); vazio [] nao e falta (opcional).
  IF 'aviamentos' = ANY(v_campos) THEN
    v_prod := v_prod || jsonb_build_object('aviamentos', coalesce(v_extras -> 'aviamentos', '[]'::jsonb));
  END IF;

  -- [pai-cor v1] SKU do PAI de cada cor = o Formato do SKU da loja SEM a parte `tamanho` (_sku_config_sem_tamanho; regra do dono: tudo menos o tamanho, as demais partes na mesma ordem),
  -- pelo resolvedor do SKU. UMA leitura, como o nivel 2 do Exportar (_exportar_produtos_core): as cores vem das MESMAS 3 origens de _skus_calc_ref_tipo (interno: Tecido 1; revenda;
  -- importado), DISTINCT ON (variante_key) pela menor ordem (o mesmo desempate dele), e a cor/apelido na MESMA forma {id,nome,sigla}. _skus_calc_ref_tipo nao devolve ids/siglas.
  -- Formato NULL/sem partes, sem REF ou cor sem sigla: o resolvedor devolve sku NULL (decisao A do dono) ou so a sigla (sem REF) - ver as faltas depois do loop.
  v_skucfg2 := public._sku_config_sem_tamanho(v_skucfg);
  SELECT coalesce(jsonb_object_agg(x.vkey::text, x.res), '{}'::jsonb) INTO v_skus_cor
    FROM (
      SELECT DISTINCT ON (va.vkey) va.vkey,
             public._sku_resolver(
               v_skucfg2, m.ref::text,
               CASE WHEN c2.id IS NULL THEN NULL ELSE jsonb_build_object('id', c2.id, 'nome', c2.nome, 'sigla', c2.sigla_sku) END,
               CASE WHEN a2.id IS NULL THEN NULL ELSE jsonb_build_object('id', a2.id, 'nome', a2.nome, 'sigla', a2.sigla_sku) END,
               NULL, v_tipo, NULL) AS res
        FROM (
          SELECT public._sku_variante_key(vt.cor_id, vt.cor_apelido_id) AS vkey, mtv.ordem AS vordem, vt.cor_id AS vcor, vt.cor_apelido_id AS vapelido
            FROM public.modelo_tecidos mt
            JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
            JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
           WHERE coalesce(m.origem, 'interno') = 'interno' AND mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
          UNION ALL
          SELECT public._sku_variante_key(pv.cor_id, pv.cor_apelido_id), pv.ordem, pv.cor_id, pv.cor_apelido_id
            FROM public.produtos_acabados pa
            JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
           WHERE coalesce(m.origem, 'interno') = 'revenda' AND pa.modelo_id = m.id
          UNION ALL
          SELECT public._sku_variante_key(iv.cor_id, iv.cor_apelido_id), iv.ordem, iv.cor_id, iv.cor_apelido_id
            FROM public.produtos_importados pi
            JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
           WHERE coalesce(m.origem, 'interno') = 'importado' AND pi.modelo_id = m.id
        ) va
        LEFT JOIN public.cores c2 ON c2.id = va.vcor
        LEFT JOIN public.cores_apelido a2 ON a2.id = va.vapelido
       ORDER BY va.vkey, va.vordem
    ) x;

  -- SUBLINHAS: variante × tamanho com grade > 0 (mesma matriz do SKU) + o SKU GRAVADO (D7)
  FOR s IN
    SELECT k.variante_key, k.variante_ordem, k.cor_nome, k.apelido_nome, k.tamanho_key, k.tamanho_ordem,
           sk.id AS sku_id, sk.sku AS sku, sk.rev AS sku_rev, sk.manual AS manual, k.sku AS sku_previsto
      FROM public._skus_calc_ref_tipo(m.id, m.ref, v_tipo) k
      LEFT JOIN public.modelo_skus sk
        ON sk.modelo_id = m.id AND sk.variante_key = k.variante_key AND sk.tamanho_key = k.tamanho_key
     -- [pai-cor v1] A8: desempate de variante_ordem POR variante_key (a mesma ordem do Exportar) - as filhas de uma cor ficam contiguas e o pai sai 1x por cor
     ORDER BY k.variante_ordem NULLS LAST, k.variante_key, k.tamanho_ordem NULLS LAST, k.tamanho_key
  LOOP
    -- [pai-cor v1] a 1a filha de cada cor emite ANTES dela a linha PAI da cor: tipo 'pai', ordem continua (conta em v_n), variante_key da cor, tamanho_key NULL, fotos [].
    -- Valores: nome/titulo/cor da sublinha SEM tamanho; ref_sku = SKU da cor (Formato sem o tamanho); tamanho NULL; foto/aviamentos nao entram (o site copia aviamentos da linha do produto);
    -- o resto herda do produto (como as filhas). Falta (so com ref_sku marcado, decisao A): pai sem SKU (sem Formato, sem sigla de cor, sem cor) conta em v_sem_skucor.
    IF s.variante_key IS DISTINCT FROM v_vk_atual THEN
      v_vk_atual := s.variante_key;
      v_n := v_n + 1;
      v_res := v_skus_cor -> s.variante_key::text;
      v_sku_cor := nullif(btrim(coalesce(v_res ->> 'sku', '')), '');
      v_pai_nome := public._integracao_nome_sublinha(m.nome, s.cor_nome, s.apelido_nome, NULL, v_modo);
      v_pai_titulo := public._integracao_titulo_sublinha(v_prod ->> 'titulo', s.cor_nome, s.apelido_nome, v_modo);
      v_pai := '{}'::jsonb;
      FOREACH c IN ARRAY v_campos LOOP
        CONTINUE WHEN c = 'foto';
        CONTINUE WHEN c = 'aviamentos';  -- array so no produto (a linha pai nao o leva)
        v_pai := v_pai || jsonb_build_object(c, CASE c
          WHEN 'nome' THEN coalesce(to_jsonb(v_pai_nome), 'null'::jsonb)
          WHEN 'ref_sku' THEN coalesce(to_jsonb(v_sku_cor), 'null'::jsonb)
          WHEN 'cor_base' THEN coalesce(to_jsonb(s.cor_nome), 'null'::jsonb)
          WHEN 'cor_apelido' THEN coalesce(to_jsonb(s.apelido_nome), 'null'::jsonb)
          WHEN 'tamanho' THEN 'null'::jsonb
          WHEN 'titulo' THEN coalesce(to_jsonb(v_pai_titulo), 'null'::jsonb)
          ELSE coalesce(v_prod -> c, 'null'::jsonb)
        END);
      END LOOP;
      IF 'ref_sku' = ANY(v_campos) AND (v_sku_cor IS NULL OR jsonb_array_length(coalesce(v_res -> 'faltas', '[]'::jsonb)) > 0) THEN
        v_sem_skucor := v_sem_skucor + 1;
        IF v_ex_skucor IS NULL THEN
          v_ex_skucor := coalesce(s.cor_nome, 'sem cor');
        END IF;
      END IF;
      v_linhas := v_linhas || jsonb_build_array(jsonb_build_object(
        'tipo', 'pai', 'ordem', v_n, 'variante_key', s.variante_key, 'tamanho_key', NULL,
        'valores', v_pai, 'fotos', '[]'::jsonb));
      v_pais := v_pais || jsonb_build_array(jsonb_build_object(
        'variante_key', s.variante_key, 'variante_ordem', s.variante_ordem, 'cor_nome', s.cor_nome, 'apelido_nome', s.apelido_nome,
        'sku_cor', v_sku_cor, 'nome', v_pai_nome, 'titulo', v_pai_titulo));
    END IF;
    v_n := v_n + 1;
    v_tam := nullif(coalesce(public._sku_tamanho_lado(s.tamanho_key, v_tipo), s.tamanho_key), '');
    v_linha := '{}'::jsonb;
    FOREACH c IN ARRAY v_campos LOOP
      CONTINUE WHEN c = 'foto';
      CONTINUE WHEN c = 'aviamentos';  -- [tecav v1] array so no produto
      v_linha := v_linha || jsonb_build_object(c, CASE c
        WHEN 'nome' THEN coalesce(to_jsonb(public._integracao_nome_sublinha(m.nome, s.cor_nome, s.apelido_nome, v_tam, v_modo)), 'null'::jsonb)
        WHEN 'ref_sku' THEN coalesce(to_jsonb(nullif(btrim(coalesce(s.sku, '')), '')), 'null'::jsonb)
        WHEN 'cor_base' THEN coalesce(to_jsonb(s.cor_nome), 'null'::jsonb)
        WHEN 'cor_apelido' THEN coalesce(to_jsonb(s.apelido_nome), 'null'::jsonb)
        WHEN 'tamanho' THEN coalesce(to_jsonb(v_tam), 'null'::jsonb)
        -- [urg r8] titulo da sublinha = titulo efetivo do produto + cor antes do ultimo ' | ' (calculado; nao editavel na filha)
        WHEN 'titulo' THEN coalesce(to_jsonb(public._integracao_titulo_sublinha(v_prod ->> 'titulo', s.cor_nome, s.apelido_nome, v_modo)), 'null'::jsonb)
        ELSE coalesce(v_prod -> c, 'null'::jsonb)
      END);
    END LOOP;
    IF 'ref_sku' = ANY(v_campos) AND nullif(btrim(coalesce(s.sku, '')), '') IS NULL THEN
      v_sem_sku := v_sem_sku + 1;
      IF v_ex_sku IS NULL THEN
        v_ex_sku := coalesce(s.cor_nome, 'sem cor') || ', tam. ' || coalesce(v_tam, s.tamanho_key);
      END IF;
    END IF;
    -- medios R14 sku #3: SKU gravado automatico (nao manual) diferente do PREVISTO (_skus_calc_ref_tipo.sku = o que o
    -- Regerar gravaria; mesma regra do 'muda' do _skus_plano) = falta "SKU desatualizado - Regerar". So conta com o
    -- previsto calculavel (sem falta de sigla/REF) e o gravado preenchido; manual nunca. Muda so faltas/completo - o
    -- retrato (valores, marcador v=2) e o mesmo de antes.
    IF 'ref_sku' = ANY(v_campos) AND nullif(btrim(coalesce(s.sku, '')), '') IS NOT NULL
       AND NOT coalesce(s.manual, false) AND nullif(btrim(coalesce(s.sku_previsto, '')), '') IS NOT NULL
       AND s.sku IS DISTINCT FROM s.sku_previsto THEN
      v_sku_desat := v_sku_desat + 1;
      IF v_ex_desat IS NULL THEN
        v_ex_desat := coalesce(s.cor_nome, 'sem cor') || ', tam. ' || coalesce(v_tam, s.tamanho_key) || ': ' || s.sku || ' -> ' || s.sku_previsto;
      END IF;
    END IF;
    IF 'cor_base' = ANY(v_campos) AND s.cor_nome IS NULL THEN
      v_sem_cor := v_sem_cor + 1;
    END IF;
    IF 'tamanho' = ANY(v_campos) AND v_tam IS NULL THEN
      v_sem_tam := v_sem_tam + 1;
    END IF;
    v_linhas := v_linhas || jsonb_build_array(jsonb_build_object(
      'tipo', 'variante', 'ordem', v_n, 'variante_key', s.variante_key, 'tamanho_key', s.tamanho_key,
      'valores', v_linha, 'fotos', '[]'::jsonb));
    v_meta := v_meta || jsonb_build_array(jsonb_build_object(
      'variante_key', s.variante_key, 'tamanho_key', s.tamanho_key, 'variante_ordem', s.variante_ordem,
      'tamanho_ordem', s.tamanho_ordem, 'cor_nome', s.cor_nome, 'apelido_nome', s.apelido_nome, 'tamanho', v_tam,
      'sku_id', s.sku_id, 'sku', s.sku, 'sku_rev', s.sku_rev, 'manual', coalesce(s.manual, false)));
  END LOOP;

  IF v_n = 0 AND v_campos && ARRAY['ref_sku', 'cor_base', 'cor_apelido', 'tamanho']::text[] THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'variantes', 'texto', 'variantes cor × tamanho'));
  END IF;
  IF v_sem_sku = 1 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku', 'texto', '1 variante sem SKU (' || v_ex_sku || ')'));
  ELSIF v_sem_sku > 1 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku', 'texto',
      v_sem_sku || ' variantes sem SKU (ex.: ' || v_ex_sku || ')'));
  END IF;
  -- [pai-cor v1] decisao A do dono: cor cujo SKU do PAI nao se calcula (loja sem Formato do SKU, cor sem sigla, variante sem cor) NAO integra - so com ref_sku marcado
  IF v_sem_skucor > 0 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku', 'texto',
      v_sem_skucor || ' cor(es) sem SKU até a cor (ex.: ' || v_ex_skucor || ')'));
  END IF;
  IF v_sku_desat = 1 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku', 'texto',
      '1 SKU desatualizado — Regerar (' || v_ex_desat || ')'));
  ELSIF v_sku_desat > 1 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku', 'texto',
      v_sku_desat || ' SKUs desatualizados — Regerar (ex.: ' || v_ex_desat || ')'));
  END IF;
  IF v_sem_cor > 0 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'cor_base', 'texto', v_sem_cor || ' variante(s) sem cor base'));
  END IF;
  IF v_sem_tam > 0 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'tamanho', 'texto', v_sem_tam || ' variante(s) sem tamanho'));
  END IF;
  -- ruling do controlador, revisão T2 Minor #5: "Tamanho em" NULL nunca é assumido como letra em silêncio — vira
  -- falta sempre que tamanho/ref_sku estiver marcado (mesmo v_tipo continuando 'letra' só para montar a matriz acima).
  IF m.tamanho_tipo IS NULL AND v_campos && ARRAY['tamanho', 'ref_sku']::text[] THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'tamanho_tipo', 'texto', 'Tamanho em'));
  END IF;

  -- FOTOS (só se "Foto do Modelo" marcado): modelos.fotos_modelo nas 3 origens (B1b)
  IF 'foto' = ANY(v_campos) THEN
    v_fotos := coalesce(m.fotos_modelo, '{}'::text[]);
    IF cardinality(v_fotos) = 0 THEN
      v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'foto', 'texto', 'Foto do Modelo'));
    -- Minor #6: além do prefixo <tenant>/, falha fechado em qualquer segmento '..'/'.'/vazio (rejeita '//','/./','/../')
    ELSIF EXISTS (SELECT 1 FROM unnest(v_fotos) AS p(x)
                   WHERE p.x IS NULL OR NOT starts_with(p.x, m.tenant_id::text || '/')
                      OR EXISTS (SELECT 1 FROM unnest(string_to_array(p.x, '/')) AS seg(s) WHERE seg.s IN ('', '.', '..'))) THEN
      v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'foto', 'texto', 'foto de outra loja'));
    END IF;
  END IF;

  -- conjunto de cores do ESPELHO do comprado (trava das variantes — D11)
  IF m.origem = 'revenda' THEN
    v_chaves := ARRAY(SELECT DISTINCT public._sku_variante_key(pv.cor_id, pv.cor_apelido_id)
                        FROM public.produtos_acabados pa
                        JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
                       WHERE pa.modelo_id = m.id ORDER BY 1);
  ELSIF m.origem = 'importado' THEN
    v_chaves := ARRAY(SELECT DISTINCT public._sku_variante_key(iv.cor_id, iv.cor_apelido_id)
                        FROM public.produtos_importados pi
                        JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
                       WHERE pi.modelo_id = m.id ORDER BY 1);
  END IF;

  -- ruling do controlador, revisão T4 #1 (Important #1, opção b) + re-review A (Important, residual do #1):
  -- 'nome' marcado em produto revenda/importado vira falta quando o nome do card (modelos.nome) diverge do
  -- nome do PRODUTO ESPELHO. O card do Produto Acabado (_salvar_produto_acabado_core) sempre copia
  -- produtos_acabados.nome -> modelos.nome a cada save — se o usuário renomeou só o card no Sheet do
  -- Planejamento, todo save do PA volta a travar com integracao_travado: nome mesmo sem editar nada de fato.
  -- A falta avisa ANTES do marcar (o retrato fica incompleto e marcar recusa) em vez de deixar o produto
  -- travado destravável só por voltar/desfazer. _salvar_produto_importado_core NÃO grava nome/ref em modelos
  -- (confirmado lendo 20260904180000_produto_importado_fixes_review.sql) — mas a checagem entra igual para o
  -- importado por SIMETRIA/robustez a uma mudança futura desse core (o teste cobre só o caso revenda, que é
  -- o alcançável hoje). Re-review A: a comparação tem que ser EXATA como o save do espelho grava e como a
  -- trava (fn_integracao_trava_modelos, NEW.nome IS DISTINCT FROM OLD.nome) compara — SEM btrim. O
  -- _salvar_produto_acabado_core grava `v_nome := nullif(_dados->>'nome','')` (raw, sem trim) direto em
  -- modelos.nome; comparar com btrim aqui deixava passar uma diferença SÓ de espaço ('Blusa ' × 'Blusa'),
  -- que a trava recusaria do mesmo jeito (ela também não faz trim) — o mesmo beco sem saída que a falta foi
  -- criada pra evitar. Fix: `nullif(x,'') IS DISTINCT FROM nullif(y,'')` dos dois lados (raw, não btrim) —
  -- '' e NULL contam como iguais (o mesmo `nullif` que o _core usa), mas qualquer outra diferença, inclusive
  -- só de espaço, vira falta.
  IF 'nome' = ANY(v_campos) THEN
    IF m.origem = 'revenda' THEN
      IF EXISTS (SELECT 1 FROM public.produtos_acabados pa
                  WHERE pa.modelo_id = m.id
                    AND nullif(pa.nome::text, '') IS DISTINCT FROM nullif(m.nome::text, '')) THEN
        v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'nome',
          'texto', 'Nome diferente do Produto Acabado'));
      END IF;
    ELSIF m.origem = 'importado' THEN
      IF EXISTS (SELECT 1 FROM public.produtos_importados pi
                  WHERE pi.modelo_id = m.id
                    AND nullif(pi.nome::text, '') IS DISTINCT FROM nullif(m.nome::text, '')) THEN
        v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'nome',
          'texto', 'Nome diferente do Produto Importado'));
      END IF;
    END IF;
  END IF;

  -- ruling do controlador, revisão T5 #2 (Important #1 parte 2, plan-mandated): mesmo padrão da falta de nome
  -- acima, agora para REF — 'ref_sku' marcado e a REF do card diferente da REF do espelho vira falta ANTES do
  -- marcar (o usuário vê e resolve igualando as REFs, em vez de a mão dupla da migration 5 sobrescrever uma REF
  -- em silêncio). Comparação EXATA (nullif dos dois lados, sem btrim) — mesmo estilo da falta de nome. A
  -- reconciliação ÚNICA dos 34 pares já divergentes na cópia (achado da revisão) fica PENDENTE de decisão do
  -- dono — nenhum backfill é feito aqui, só o check daqui pra frente.
  IF 'ref_sku' = ANY(v_campos) THEN
    IF m.origem = 'revenda' THEN
      IF EXISTS (SELECT 1 FROM public.produtos_acabados pa
                  WHERE pa.modelo_id = m.id
                    AND nullif(pa.ref::text, '') IS DISTINCT FROM nullif(m.ref::text, '')) THEN
        v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku',
          'texto', 'REF diferente do Produto Acabado'));
      END IF;
    ELSIF m.origem = 'importado' THEN
      IF EXISTS (SELECT 1 FROM public.produtos_importados pi
                  WHERE pi.modelo_id = m.id
                    AND nullif(pi.ref::text, '') IS DISTINCT FROM nullif(m.ref::text, '')) THEN
        v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku',
          'texto', 'REF diferente do Produto Importado'));
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'retrato', jsonb_build_object('v', 6, 'campos', to_jsonb(v_campos),
      'linhas', jsonb_build_array(jsonb_build_object('tipo', 'produto', 'ordem', 0, 'valores', v_prod,
                                                      'fotos', to_jsonb(v_fotos))) || v_linhas),
    'faltas', v_faltas,
    'completo', jsonb_array_length(v_faltas) = 0,
    'variantes_chaves', to_jsonb(v_chaves),
    'meta', v_meta,
    'pais', v_pais);
END
$function$;;

CREATE OR REPLACE FUNCTION public.integracao_marcar(_itens jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public._integracao_exige(true);
  v_cfg public.integracao_config;
  v_ids uuid[];
  v_id uuid;
  v_custos jsonb;
  v_loja text;
  v_ret jsonb;
  v_ass text;
  v_chaves uuid[];
  v_n integer := 0;
  r record;
BEGIN
  IF jsonb_typeof(_itens) IS DISTINCT FROM 'array' OR jsonb_array_length(_itens) = 0 OR jsonb_array_length(_itens) > 200 THEN
    RAISE EXCEPTION 'Envie de 1 a 200 produtos para integrar.' USING ERRCODE = 'P0001';
  END IF;
  -- Revisão T3 #3 (Minor #3): modelo_id duplicado no payload tornaria o DISTINCT ON abaixo não-determinístico
  -- (2 assinaturas diferentes pro mesmo produto — qual vale?); recusa cedo, ANTES de qualquer trava.
  -- resíduos T7 #6 (T3 C, ruling do controlador): (a) item SEM modelo_id é recusado com mensagem PRÓPRIA, ANTES do
  -- check de duplicata (senão 2 itens sem modelo_id caem no check de baixo com count(DISTINCT NULL)=0, que NUNCA
  -- bate com count(*), e o usuário veria "Produto repetido" para um erro que não é sobre repetição); (b) a
  -- comparação de duplicata agora casta pra uuid ANTES do DISTINCT — um mesmo UUID em caixa alta/baixa
  -- (ex.: 'ABC...' vs 'abc...') tem representação TEXTUAL diferente mas é o MESMO produto; sem o cast, count(DISTINCT
  -- text) contaria os 2 como produtos diferentes e o duplicado passaria batido.
  -- ruling do controlador, revisão T7 #11 (fix round 1, Minor 3): o mesmo check agora recusa também um modelo_id
  -- que NÃO é string (número, objeto, array, jsonb null) e uma string que não tem cara de uuid — ANTES do cast
  -- ::uuid mais abaixo, que doutra forma estouraria 22P02 cru (sem tradução PT). Comportamento ESCOLHIDO (documentado
  -- aqui, não é acidental): o formato aceito é o MESMO que o cast ::uuid do Postgres aceita de fato — 32 hex, com OU
  -- sem os hifens 8-4-4-4-12, opcionalmente entre chaves ('{...}') — não só a grafia canônica com hifens. Uma string
  -- MAIS RESTRITIVA (só a forma com hifens) rejeitaria como "sem modelo_id" um id que o ::uuid abaixo aceitaria de
  -- bom grado, recusando por engano uma requisição válida só por causa da formatação. O count(DISTINCT ...::uuid) e
  -- os JOINs abaixo continuam castando a MESMA string (agora garantidamente aceita pelo cast) — nada muda ali.
  -- ruling do controlador, revisão T7 #12 (fix round 2, re-review round 1 Minor 3): a 1ª versão do regex tinha
  -- \{? e \}? INDEPENDENTES, então uma string com só UMA chave ("{<uuid>" ou "<uuid>}") passava o regex mas o
  -- ::uuid rejeita chaves desbalanceadas — 22P02 cru continuava alcançável nesses 2 casos. Fix: as chaves agora
  -- são um par ATÔMICO — '^(\{H\}|H)$', H = 8-4-4-4-12 hex com hifens opcionais — então só "sem chave nenhuma" ou
  -- "as duas chaves" passam; uma chave sozinha cai no "sem modelo_id" (P0001), nunca chega ao cast.
  IF (SELECT count(*) FILTER (WHERE jsonb_typeof(e.x -> 'modelo_id') IS DISTINCT FROM 'string'
                                  OR NOT (e.x ->> 'modelo_id' ~* '^(\{[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}|[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})$'))
        FROM jsonb_array_elements(_itens) AS e(x)) > 0 THEN
    RAISE EXCEPTION 'Envie o modelo_id de cada produto.' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(_itens) AS e(x)) <>
     (SELECT count(DISTINCT (e.x ->> 'modelo_id')::uuid) FROM jsonb_array_elements(_itens) AS e(x)) THEN
    RAISE EXCEPTION 'Produto repetido na lista — envie cada produto uma vez só.' USING ERRCODE = 'P0001';
  END IF;
  v_cfg := public._integracao_cfg(v_tenant);
  -- P-75 A: com "Preço de custo" marcado, só integra quem pode VER custos
  IF 'preco_custo' = ANY(v_cfg.campos) AND NOT public._pode_ver_custos() THEN
    RAISE EXCEPTION 'integracao_sem_custo: preco de custo marcado exige ver custos' USING ERRCODE = '42501';
  END IF;
  v_ids := ARRAY(SELECT DISTINCT (e.x ->> 'modelo_id')::uuid FROM jsonb_array_elements(_itens) AS e(x) ORDER BY 1);
  IF (SELECT count(*) FROM public.modelos m WHERE m.id = ANY(v_ids) AND m.tenant_id = v_tenant) <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'Produto não encontrado nesta loja.' USING ERRCODE = 'P0001';
  END IF;
  -- Revisão T3 #1 (Important #1, plan-mandated): serializa com os gravadores de SKU ANTES do lock de linha em
  -- modelos — mesma chave ('sku_modelo:'||id), MESMO hashtextextended, loop FOREACH (não PERFORM…FROM unnest: o
  -- planner pode avaliar a função volátil do target-list antes do ORDER BY). v_ids já vem ordenado (linha acima),
  -- então 2 marcar em massa concorrentes pedem as travas na MESMA ordem — sem deadlock com eles mesmos nem com os
  -- gravadores de SKU (que travam 1 modelo por vez).
  FOREACH v_id IN ARRAY v_ids LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('sku_modelo:' || v_id::text, 0));
  END LOOP;
  -- trava em ordem estável (2 integrações em massa não se travam mutuamente) e serializa com a edição do card (§9)
  -- N3 (G-plano do plano): FOR NO KEY UPDATE basta (não bloqueia FKs que apontam para modelos)
  PERFORM 1 FROM public.modelos m WHERE m.id = ANY(v_ids) ORDER BY m.id FOR NO KEY UPDATE;
  PERFORM 1 FROM public.integracao_produtos ip WHERE ip.modelo_id = ANY(v_ids) ORDER BY ip.modelo_id FOR UPDATE;
  v_custos := coalesce(public._custo_unitario_modelos_core(v_ids), '{}'::jsonb);
  SELECT t.nome INTO v_loja FROM public.tenants t WHERE t.id = v_tenant;
  FOR r IN
    SELECT DISTINCT ON (m.id) m.id AS modelo_id, e.x ->> 'assinatura' AS assinatura, m.nome AS nome,
           coalesce(ip.estado, 'nao_integravel') AS estado, ip.id AS ip_id,
           (coalesce(m.status_planejamento, '') = 'reprovado'
            OR lower(btrim(coalesce(m.status_desenvolvimento, ''))) = 'reprovado') AS reprovado
      FROM jsonb_array_elements(_itens) AS e(x)
      JOIN public.modelos m ON m.id = (e.x ->> 'modelo_id')::uuid
      LEFT JOIN public.integracao_produtos ip ON ip.modelo_id = m.id
     ORDER BY m.id
  LOOP
    IF r.estado <> 'nao_integravel' THEN
      RAISE EXCEPTION 'integracao_mudou: produto % ja esta %', r.modelo_id, r.estado USING ERRCODE = 'P0409';
    END IF;
    -- ruling do controlador, G-migration fix 1 #G6 (B-M10): reconfere o modulo `criacao` E o modulo da ORIGEM
    -- (produto_acabado/produto_importado), o MESMO predicado base que integracao_salvar reconfere via
    -- _integracao_gates — sem isso, dava pra marcar (e travar) um produto de revenda com o modulo
    -- produto_acabado desligado. Mesma mensagem/ERRCODE do salvar (integracao_sem_permissao: <gate>, 42501).
    -- ruling do controlador, G-migration fix 2 #H3 (A + B-DM-3): a checagem NÃO compara mais o TEXTO do motivo
    -- (frágil — qualquer edição de copy destravaria isto em silêncio). _integracao_gates agora expõe
    -- 'modulo_bloqueado' (chave ASCII estável, true só quando o motivo de base é de módulo) — usa ISSO.
    IF coalesce((public._integracao_gates(r.modelo_id) ->> 'modulo_bloqueado')::boolean, false) THEN
      RAISE EXCEPTION 'integracao_sem_permissao: compartilhado' USING ERRCODE = '42501';
    END IF;
    IF r.reprovado THEN
      RAISE EXCEPTION 'O produto "%" está reprovado e não pode ser integrado.', r.nome USING ERRCODE = 'P0001';
    END IF;
    v_ret := public._integracao_retrato_core(r.modelo_id, v_cfg.campos, v_custos -> r.modelo_id::text);
    v_ass := public._integracao_assinar(v_ret -> 'retrato');
    IF v_ass IS DISTINCT FROM r.assinatura THEN
      RAISE EXCEPTION 'integracao_mudou: produto % mudou desde o resumo', r.modelo_id USING ERRCODE = 'P0409';
    END IF;
    IF NOT (v_ret ->> 'completo')::boolean THEN
      RAISE EXCEPTION 'O produto "%" está incompleto — faltam: %.', r.nome,
        (SELECT string_agg(f.x ->> 'texto', ', ') FROM jsonb_array_elements(v_ret -> 'faltas') AS f(x))
        USING ERRCODE = 'P0001';
    END IF;
    v_chaves := CASE WHEN jsonb_typeof(v_ret -> 'variantes_chaves') = 'array'
                     THEN ARRAY(SELECT k.x::uuid FROM jsonb_array_elements_text(v_ret -> 'variantes_chaves') AS k(x)) END;
    IF r.ip_id IS NULL THEN
      INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado, campos, retrato, assinatura, variantes_chaves,
                                              marcado_por, marcado_em)
      VALUES (v_tenant, r.modelo_id, 'integravel', v_cfg.campos, v_ret -> 'retrato', v_ass, v_chaves, auth.uid(), now());
    ELSE
      UPDATE public.integracao_produtos
         SET estado = 'integravel', campos = v_cfg.campos, retrato = v_ret -> 'retrato', assinatura = v_ass,
             variantes_chaves = v_chaves, marcado_por = auth.uid(), marcado_em = now(), integrado_em = NULL,
             integrado_chave_id = NULL, rev = rev + 1, atualizado_em = now()
       WHERE id = r.ip_id;
    END IF;
    DELETE FROM public.integracao_linhas WHERE modelo_id = r.modelo_id;
    INSERT INTO public.integracao_linhas (tenant_id, loja_nome, modelo_id, tipo, ordem, nome, ref_sku, preco_anterior,
      preco_venda, peso, ncm, preco_custo, cor_base, cor_apelido, tamanho, titulo, descricao, keywords, metatag,
      comprimento, largura, altura, colecao, categoria_tecido, linha, subcategoria_tecido, aviamentos, fotos,
      variante_key, tamanho_key)  -- [tecav v1] [pai-cor v1]
    SELECT v_tenant, coalesce(v_loja, ''), r.modelo_id, l.x ->> 'tipo', (l.x ->> 'ordem')::integer,
           l.x -> 'valores' ->> 'nome', l.x -> 'valores' ->> 'ref_sku', l.x -> 'valores' ->> 'preco_anterior',
           l.x -> 'valores' ->> 'preco_venda', l.x -> 'valores' ->> 'peso', l.x -> 'valores' ->> 'ncm',
           l.x -> 'valores' ->> 'preco_custo', l.x -> 'valores' ->> 'cor_base', l.x -> 'valores' ->> 'cor_apelido',
           l.x -> 'valores' ->> 'tamanho', l.x -> 'valores' ->> 'titulo', l.x -> 'valores' ->> 'descricao',
           l.x -> 'valores' ->> 'keywords', l.x -> 'valores' ->> 'metatag', l.x -> 'valores' ->> 'comprimento',
           l.x -> 'valores' ->> 'largura', l.x -> 'valores' ->> 'altura',
           l.x -> 'valores' ->> 'colecao', l.x -> 'valores' ->> 'categoria_tecido', l.x -> 'valores' ->> 'linha',  -- Release I3
           l.x -> 'valores' ->> 'subcategoria_tecido',  -- [tecav v1] texto
           CASE WHEN jsonb_typeof(l.x -> 'valores' -> 'aviamentos') = 'array' THEN l.x -> 'valores' -> 'aviamentos' ELSE NULL END,  -- [tecav v1] array jsonb (so no produto)
           ARRAY(SELECT fo.x FROM jsonb_array_elements_text(coalesce(l.x -> 'fotos', '[]'::jsonb)) AS fo(x)),
           nullif(l.x ->> 'variante_key', '')::uuid, l.x ->> 'tamanho_key'  -- [pai-cor v1] produto: NULL/NULL; pai: variante_key; variante: variante_key + tamanho_key
      FROM jsonb_array_elements(v_ret -> 'retrato' -> 'linhas') AS l(x);
    PERFORM public._integracao_logar(v_tenant, 'integrar', r.modelo_id,
      jsonb_build_object('campos', cardinality(v_cfg.campos),
                         -- [pai-cor v1] sublinhas = so as variantes; pais = as linhas pai (1 por cor)
                         'sublinhas', (SELECT count(*) FROM jsonb_array_elements(v_ret -> 'retrato' -> 'linhas') AS lx(x) WHERE lx.x ->> 'tipo' = 'variante'),
                         'pais', (SELECT count(*) FROM jsonb_array_elements(v_ret -> 'retrato' -> 'linhas') AS lx(x) WHERE lx.x ->> 'tipo' = 'pai')), NULL);
    v_n := v_n + 1;
  END LOOP;
  RETURN jsonb_build_object('marcados', v_n);
END
$function$;;

CREATE OR REPLACE FUNCTION public._integracao_exemplo(_campos text[], _pagina integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_campos text[] := ARRAY(SELECT u.x FROM unnest(public._integracao_layout()) WITH ORDINALITY AS u(x, n)
                            WHERE u.x = ANY(coalesce(_campos, '{}'::text[])) ORDER BY u.n);
  v_pag integer := least(greatest(coalesce(_pagina, 1), 1), 2);
  v_out jsonb := '[]'::jsonb;
  v_i integer;
  v_ref text;
  v_nome text;
  v_desc text;
  v_base jsonb;
  v_linha jsonb;
  v_linhas jsonb;
  v_tam text;
  v_vk uuid;  -- [pai-cor v1]
BEGIN
  -- P-82 A: produtos FICTÍCIOS no formato real (mesmas colunas marcadas da loja), 2 por página, 2 páginas. NUNCA lê produto.
  FOR v_i IN ((v_pag - 1) * 2 + 1)..((v_pag - 1) * 2 + 2) LOOP
    v_ref := 'EXPL' || lpad(v_i::text, 4, '0');
    v_nome := 'Produto Exemplo ' || v_i;
    v_desc := 'Descrição de exemplo do produto ' || v_i || '.';
    v_base := jsonb_build_object('nome', v_nome, 'ref_sku', v_ref, 'preco_anterior', '109.90', 'preco_venda', '99.90',
      'peso', '0.300', 'ncm', '61091000', 'preco_custo', '42.00', 'cor_base', NULL, 'cor_apelido', NULL, 'tamanho', NULL,
      'titulo', v_nome || ' - exemplo', 'descricao', v_desc, 'keywords', 'exemplo, teste', 'metatag', v_desc,
      'comprimento', '60', 'largura', '40', 'altura', '2',
      'colecao', 'Coleção Exemplo', 'categoria_tecido', 'Malha', 'linha', 'Casual',  -- Release I3 (não obrigatórios)
      'subcategoria_tecido', 'Malha Fina',  -- [tecav v1]
      'aviamentos', jsonb_build_array(jsonb_build_object('categoria', 'Botão', 'subcategoria', 'Metal'),
                                      jsonb_build_object('categoria', 'Zíper', 'subcategoria', 'Invisível')));  -- [tecav v1]
    v_linhas := jsonb_build_array(jsonb_build_object('tipo', 'produto', 'valores',
      (SELECT coalesce(jsonb_agg(CASE WHEN u.x = 'foto' THEN '["exemplo"]'::jsonb ELSE coalesce(v_base -> u.x, 'null'::jsonb) END
                                 ORDER BY u.n), '[]'::jsonb)
         FROM unnest(v_campos) WITH ORDINALITY AS u(x, n))));
    -- [pai-cor v1] a linha PAI da cor do exemplo (1 por produto): variante_key NO NIVEL DA LINHA (md5 estavel por produto - a funcao segue IMMUTABLE; as 2 filhas levam a MESMA),
    -- SKU = REF + '-COR' (o SKU sem o tamanho), nome/titulo da cor sem tamanho, tamanho vazio; aviamentos [] (so o produto os leva, como numa linha pai gravada).
    v_vk := md5('exemplo-pai-' || v_i::text)::uuid;
    v_linha := v_base || jsonb_build_object('nome', v_nome || ' Cor Exemplo', 'ref_sku', v_ref || '-COR',
      'titulo', public._integracao_titulo_sublinha(v_base ->> 'titulo', 'Cor Exemplo', 'Apelido Exemplo', 'cor_base'),
      'cor_base', 'Cor Exemplo', 'cor_apelido', 'Apelido Exemplo', 'tamanho', NULL, 'aviamentos', '[]'::jsonb);
    v_linhas := v_linhas || jsonb_build_array(jsonb_build_object('tipo', 'pai', 'variante_key', v_vk, 'tamanho_key', NULL, 'valores',
      (SELECT coalesce(jsonb_agg(CASE WHEN u.x = 'foto' THEN '[]'::jsonb ELSE coalesce(v_linha -> u.x, 'null'::jsonb) END
                                 ORDER BY u.n), '[]'::jsonb)
         FROM unnest(v_campos) WITH ORDINALITY AS u(x, n))));
    FOREACH v_tam IN ARRAY ARRAY['P', 'M'] LOOP
      v_linha := v_base || jsonb_build_object('nome', v_nome || ' Cor Exemplo ' || v_tam, 'ref_sku', v_ref || '-COR-' || v_tam,
        'titulo', public._integracao_titulo_sublinha(v_base ->> 'titulo', 'Cor Exemplo', 'Apelido Exemplo', 'cor_base'),  -- [urg r8]
        'cor_base', 'Cor Exemplo', 'cor_apelido', 'Apelido Exemplo', 'tamanho', v_tam);
      v_linhas := v_linhas || jsonb_build_array(jsonb_build_object('tipo', 'variante', 'variante_key', v_vk, 'tamanho_key', v_tam, 'valores',  -- [pai-cor v1]
        (SELECT coalesce(jsonb_agg(CASE WHEN u.x = 'foto' THEN '[]'::jsonb ELSE coalesce(v_linha -> u.x, 'null'::jsonb) END
                                   ORDER BY u.n), '[]'::jsonb)
           FROM unnest(v_campos) WITH ORDINALITY AS u(x, n))));
    END LOOP;
    v_out := v_out || jsonb_build_array(jsonb_build_object('modelo_id', 'exemplo-' || lpad(v_i::text, 4, '0'),
      'estado', 'teste', 'assinatura', NULL, 'integrado_em', NULL, 'linhas', v_linhas));
  END LOOP;
  RETURN jsonb_build_object('produtos', v_out, 'proximo_cursor',
    CASE WHEN v_pag = 1 THEN to_jsonb(encode(convert_to('{"exemplo": 2}', 'UTF8'), 'base64')) ELSE 'null'::jsonb END);
END
$function$;;

-- ======================================================================================================================================
-- 2) POS-CONDICOES: md5 DEPOIS, ACL/atributos iguais aos de antes, 1 assinatura por nome, o retrato cita o helper da T1
-- ======================================================================================================================================
DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._integracao_retrato_core(uuid,text[],jsonb)', '73cc7ed78c9d31b691cda8d46c58281b'),
      ('public.integracao_marcar(jsonb)', 'cef15b541c4ebc10055911f4b9bfd079'),
      ('public._integracao_exemplo(text[],integer)', '07f7da73cd4286fad428948fba3a6399')
    ) AS f(sig, depois) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'paicor2_pos: % nao ficou no DEPOIS esperado (%)', r.sig, r.depois USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text, ';' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.oid = ANY (ARRAY[to_regprocedure('public._integracao_retrato_core(uuid,text[],jsonb)'), to_regprocedure('public.integracao_marcar(jsonb)'), to_regprocedure('public._integracao_exemplo(text[],integer)')])) IS DISTINCT FROM current_setting('app.paicor2_antes', true) THEN
    RAISE EXCEPTION 'paicor2_pos: ACL/atributos das 3 funcoes mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_integracao_retrato_core', 'integracao_marcar', '_integracao_exemplo')) <> 3 THEN
    RAISE EXCEPTION 'paicor2_pos: sobrecarga inesperada das 3 funcoes' USING ERRCODE = 'P0001';
  END IF;
  IF strpos((SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public._integracao_retrato_core(uuid,text[],jsonb)')), '_sku_config_sem_tamanho') = 0 THEN
    RAISE EXCEPTION 'paicor2_pos: o retrato nao cita o helper da T1' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
