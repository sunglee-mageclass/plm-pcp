-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 14b: os 4 obrigatorios da Integracao entram na lista do super admin (REF / SKU, Preco de custo, Cor base, Cor apelido). Nenhuma tabela, coluna ou gatilho muda.
-- O QUE FAZ: o catalogo cresce de 39 para 43 chaves (as 4 no FIM, posicoes 40-43, as 39 de antes mantem a ordem): ref_sku_definidos, preco_custo_calculado, cor_base_definida, cor_apelido_definida. Nascem DESMARCADAS em toda loja (so a lista do super admin as liga) e valem
--   para produto fabricado E comprado (a lista de _obrig_na_comprado() nao muda). Sao independentes da lista de campos da Integracao da loja. Redefine 5 funcoes e cria 3 (cada uma com o corpo de hoje + o minimo):
--   (1) _obrig_catalogo(): +4 chaves no fim.
--   (2) _obrig_unidades(): as unidades que preenchem as 4 (D8): 'col:tamanho_tipo', 'pa:tamanho_tipo', 'pi:tamanho_tipo', 'tab:modelo_grades', 'tab:modelo_tecidos', 'tab:produto_acabado_variantes' e 'tab:produto_importado_variantes' -> REF / SKU; as 4 ultimas + as 2 de variantes -> Cor base e
--       Cor apelido; 'pa:valor_unitario' e 'pi:valor_unitario_m1' -> Preco de custo (sem unidade a condicao nao cobriria o catalogo, e o valor do produto e o que o custo previsto do comprado le). Uma unidade pode servir a varias condicoes (ja servia).
--   (3) _obrig_colunas_efetivas(uuid,boolean,text[]): REF / SKU so vale a partir da coluna em que a REF nasce (a ref_exibir_status da loja; ausente ou que sumiu do quadro = Aprovado): a coluna escolhida (propria ou `inicio`) que vier ANTES dela vale a da REF
--       (a 1a coluna do fluxo deste kanban em que a REF ja existe); se a REF nunca nasce no fluxo, REF / SKU nao e exigido. O card nunca trava por REF antes da REF nascer. So lê o quadro quando REF / SKU esta liberada.
--   (4) _avaliar_condicoes_kanban_core(uuid,uuid[]): +4 chaves, SO quando a loja liberou a chave na lista do super admin (cada uma custa uma leitura por card; fora disso a chave nem aparece no mapa).
--   (4b) _obrig_veredito(text[],jsonb,text[],boolean) (a regra D8, o PONTO UNICO em que o banco decide o que conta no SALVAR): 'ref_sku_definidos' e 'preco_custo_calculado' sao condicoes DERIVADAS (ninguem as digita: o sistema as calcula depois do Salvar) e SAEM da lista de exigidos
--       em toda regra do veredito (a 1, a 3 e a lista devolvida). Efeito: NAO impedem o Salvar em nenhum caminho (Sheet, Lista tipo Excel, Editar em massa, Importar, Produto Acabado/Importado, Integracao) e CONTINUAM impedindo SAIR da coluna (mover, arrastar, kanban automatico: o limite e o teto leem as colunas efetivas, nao o veredito) e
--       os envios (Explosao, PCP, Integracao: a conta dos faltantes do envio e propria). Sem isto o card travava justamente ao tentar preencher o campo (custo previsto do card interno so se recalcula depois do COMMIT; SKU novo so e gravado depois do Salvar do card).
--       Cor base e Cor apelido NAO mudam (ninguem as trava: sao dado digitado no cadastro do tecido ou nas variantes).
--   (5) NOVAS _obrig_cond_ref_sku(uuid), _obrig_cond_preco_custo(uuid), _obrig_cond_cor(uuid, boolean) (internas, sem EXECUTE para o navegador, NAO leem claims de JWT: funcionam no gatilho e na fila do kanban):
--       REF / SKU = espelho EXATO do trecho de REF e SKU do retrato da Integracao: REF do card; "Tamanho em" escolhido; no comprado, REF igual a do produto; matriz cor x tamanho (tamanho com grade > 0) existente; SKU gravado de cada linha; SKU
--         nao desatualizado (gravado automatico = o previsto; manual nunca); SKU "ate a cor" (Formato sem o tamanho) calculavel em cada cor.
--       Preco de custo = o custo PREVISTO por origem (interno: custo previsto do card; revenda com produto: valor x (1 - desconto) + insumos; importado com produto: custo landed) maior que zero (arredondado a 2 casas, como a Integracao). A Integracao usa o REAL depois do
--         corte (interno) ou da OC recebida (comprado): a diferenca e aceita e documentada.
--       Cor base = espelho exato (existe ao menos uma linha cor x tamanho e nenhuma sem cor base). Cor apelido = REGRA NOVA (a Integracao nao a confere): existe ao menos uma linha e nenhuma sem apelido. Interno: o cadastro do tecido (Tecido 1); comprado: as variantes do produto.
--   (6) _auditoria_dados_mascarados(text,jsonb,integer) (da 650000, Auditoria): quem NAO ve custo passa a ver, no mapa campo -> coluna da config da loja, as 4 chaves do catalogo que tem palavra de dinheiro no nome (preco_venda_preenchido, preco_atacado_preenchido,
--       preco_anterior_preenchido, preco_custo_calculado): marcar ou desmarcar um campo na lista e configuracao, nao valor de custo (decisao do dono, E-a4). A isencao e ESTREITA: so essas 4 chaves, so abaixo do 1o nivel da coluna obrig_colunas da tabela da config da loja (a recursao
--       desce com a pseudo-tabela '_obrig_json'); qualquer outra chave, coluna ou tabela segue o crivo por nome de sempre e todo valor em reais segue escondido. A lista tenant_config_obrig_permitidos.campos ja aparecia inteira (e uma lista de textos; o crivo por nome so olha
--       chave de objeto): nada muda nela. Quem ve custo recebe exatamente o que recebia. Com esta viva o texto da funcao NAO e o da 650000: o _down da 650000 (e reaplicar a 650000) recusa; desfaca ESTA antes.
--   (7) _corvo_mapa_permissao() (da 910000, corvo): as 4 chaves entram no mapa (sem isso a RPC corvo_quem_pode as ignorava). REF / SKU = quem edita o Planejamento OU o Desenvolvimento (o Sheet divide a secao Codigos: a REF e do Desenvolvimento; o "Tamanho em" e o SKU, do
--       Planejamento); Preco de custo = editar o Planejamento E ver algum custo (a regra do valor da M.O., vizinha na secao Preco e Custos); Cor base e Cor apelido = quem edita o cadastro de tecido no card interno e, na variante revenda do mapa (as cores do comprado sao as variantes do produto), quem edita o Produto Acabado ou o Produto Importado. Espelho 1:1 em src/lib/corvo/permissao.ts.
-- REAVALIACAO: as condicoes sao calculadas na hora (mover e enviar leem o dado de agora), com UMA excecao: o custo previsto do card INTERNO e um valor GUARDADO no card, recalculado pela fila adiada do COMMIT (orcamento de 3 s por COMMIT); por isso o Preco de custo nao conta no Salvar e so vale ao sair da coluna / no envio. Corrigir so o cadastro da cor, o SKU (gravar SKU, trocar o Formato do SKU) ou receber a OC (caminhos sem a porta dos obrigatorios) nao muda nada na hora: o card e reavaliado no proximo salvar ou mover.
-- JANELA DO DEPLOY: qualquer horario (so CREATE OR REPLACE; sem trava de tabela). Vai DEPOIS da 999500 na ordem da frente (993000 -> ... -> 999500 -> 999600 -> SITE); banco ANTES do site (o site novo conhece as 4 chaves).
-- DEPENDE DE: 994000/998600/999500 (_obrig_colunas_efetivas no texto da 999500; _obrig_veredito no texto da 994000), 993000 (_obrig_catalogo) e do kanban (_avaliar_condicoes_kanban_core no texto da 910000). A guarda aceita, POR FUNCAO, so o texto de ANTES ou o DEPOIS (reaplicar e no-op; estado misto passa).
--   O texto NEUTRO do _down da 994000 (freio geral ligado) em _obrig_colunas_efetivas e em _obrig_veredito e RECUSADO: para soltar o freio: 994000, 998600, 999500 e depois esta.
-- VOLTA: supabase/rollback/20261231999600_obrig_campos_integracao_down.sql (devolve as 5 ao texto de ANTES e apaga as 3 novas; nenhum dado muda: a lista do super admin e as colunas dos cards nao sao tocadas). LIFO: com esta viva, o _down da 999500 RECUSA (fixa o md5 de _obrig_colunas_efetivas): desfaca esta antes.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public._obrig_catalogo()
--       ANTES  574aed8ca45f1c9de307cdc6f08c54ba
--       DEPOIS fc4331d75a61e2de4fc4aede4bc9746c
--   public._obrig_unidades()
--       ANTES  823fddb198294f5bbbc21665b22b400a
--       DEPOIS 7177f0b4d5ac582d2095535f6730c778
--   public._obrig_colunas_efetivas(uuid,boolean,text[])
--       ANTES  58cb369a1e737cc06bd27a8431dbd018
--       DEPOIS b7553bb9aabdc9d9fe94463775c54145
--   public._avaliar_condicoes_kanban_core(uuid,uuid[])
--       ANTES  02b58368012eb56952b701029363ecfa
--       DEPOIS bd6b4dcc35ccde8e0d3981f97f341f93
--   public._obrig_veredito(text[],jsonb,text[],boolean)
--       ANTES  8d3aea7ad9693b0d671a9e07fb5b2bb2
--       DEPOIS 775581463c28d54c8da2eb73afdc14e9
--   public._auditoria_dados_mascarados(text,jsonb,integer)
--       ANTES  178a44acc89ac8fa82e41a2b1d8ea017 (a da 650000)
--       DEPOIS 52a47dcb819d00760aeb7edc207ca3ac
--   public._corvo_mapa_permissao()
--       ANTES  a87d9ea9b4394d0d127f048595b61a4e (a da 910000)
--       DEPOIS e898ff8e56a713f43c57f321d782c492
--   funcoes NOVAS (DEPOIS):
--   public._obrig_cond_ref_sku(uuid)
--       DEPOIS 924d9e11debc484049b708cb533afc4a
--   public._obrig_cond_preco_custo(uuid)
--       DEPOIS 318976348a4fb4bbe77e02aae3f96cc4
--   public._obrig_cond_cor(uuid,boolean)
--       DEPOIS 656847f16c27ffcf26b0ed9f15f33365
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
  IF to_regprocedure('public._obrig_cfg(uuid)') IS NULL OR to_regprocedure('public._obrig_na_comprado()') IS NULL
     OR to_regprocedure('public._kanban_norm(text)') IS NULL OR to_regprocedure('public._kanban_status_rows(uuid)') IS NULL
     OR to_regprocedure('public._skus_calc_ref_tipo(uuid,text,text)') IS NULL OR to_regprocedure('public._imp_custo_landed(uuid)') IS NULL THEN
    RAISE EXCEPTION 'obrig9996_dep: a 993000, a 994000 e a 999500 precisam estar aplicadas antes (faltam funcoes da regua ou do SKU)' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.tenant_config_obrig_permitidos') IS NULL THEN
    RAISE EXCEPTION 'obrig9996_dep: a tabela da lista do super admin nao existe (993000 nao aplicada)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public._obrig_catalogo()', '574aed8ca45f1c9de307cdc6f08c54ba', 'fc4331d75a61e2de4fc4aede4bc9746c'),
      ('public._obrig_unidades()', '823fddb198294f5bbbc21665b22b400a', '7177f0b4d5ac582d2095535f6730c778'),
      ('public._obrig_colunas_efetivas(uuid,boolean,text[])', '58cb369a1e737cc06bd27a8431dbd018', 'b7553bb9aabdc9d9fe94463775c54145'),
      ('public._avaliar_condicoes_kanban_core(uuid,uuid[])', '02b58368012eb56952b701029363ecfa', 'bd6b4dcc35ccde8e0d3981f97f341f93'),
      ('public._obrig_veredito(text[],jsonb,text[],boolean)', '8d3aea7ad9693b0d671a9e07fb5b2bb2', '775581463c28d54c8da2eb73afdc14e9'),
      ('public._auditoria_dados_mascarados(text,jsonb,integer)', '178a44acc89ac8fa82e41a2b1d8ea017', '52a47dcb819d00760aeb7edc207ca3ac'),
      ('public._corvo_mapa_permissao()', 'a87d9ea9b4394d0d127f048595b61a4e', 'e898ff8e56a713f43c57f321d782c492')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'obrig9996_dep: % nao existe - aplique antes a migration que a cria', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = split_part(split_part(r.sig, '.', 2), '(', 1)) <> 1 THEN
      RAISE EXCEPTION 'obrig9996_fn: ha sobrecarga estranha de % - confira antes de aplicar', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig9996_fn: % com texto inesperado (md5 %) - o freio geral da 994000 esta ligado ou ha outra mudanca por cima; nada foi alterado', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 3 novas: se ja existem, so no texto DEPOIS; nunca uma sobrecarga com outra assinatura
  FOR r IN SELECT x.sig, x.depois FROM (VALUES
      ('public._obrig_cond_ref_sku(uuid)', '924d9e11debc484049b708cb533afc4a'),
      ('public._obrig_cond_preco_custo(uuid)', '318976348a4fb4bbe77e02aae3f96cc4'),
      ('public._obrig_cond_cor(uuid,boolean)', '656847f16c27ffcf26b0ed9f15f33365')
    ) AS x(sig, depois) LOOP
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = split_part(split_part(r.sig, '.', 2), '(', 1)) > 1 THEN
      RAISE EXCEPTION 'obrig9996_fn: ha sobrecarga estranha de % - confira antes de aplicar', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF to_regprocedure(r.sig) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig9996_fn: % ja existe com texto inesperado - confira antes de aplicar', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- o ACL de hoje das 5 que ja existem, para conferir que nao mudou
  PERFORM set_config('app.obrig9996_acl', coalesce((SELECT string_agg(p.proname || ':' || coalesce(p.proacl::text, ''), ';' ORDER BY p.proname)
                       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['_obrig_catalogo', '_obrig_unidades', '_obrig_colunas_efetivas', '_avaliar_condicoes_kanban_core', '_obrig_veredito', '_auditoria_dados_mascarados', '_corvo_mapa_permissao'])), ''), true);
END
$guarda$;

-- as 3 NOVAS primeiro: o avaliador (SQL, corpo conferido na criacao) as cita
-- public._obrig_cond_ref_sku(uuid): o espelho EXATO do trecho `ref_sku` de _integracao_retrato_core (+ "Tamanho em" e a matriz cor x tamanho), SEM depender de login (nao le claims de JWT)
CREATE OR REPLACE FUNCTION public._obrig_cond_ref_sku(_modelo_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  m public.modelos%ROWTYPE;
  v_skucfg jsonb;
  v_skucfg2 jsonb;
  v_skus_cor jsonb;
BEGIN
  SELECT * INTO m FROM public.modelos WHERE id = _modelo_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  -- REF do card vazia, ou "Tamanho em" sem escolha (nunca assumido como letra): falta
  IF nullif(btrim(coalesce(m.ref, '')), '') IS NULL OR m.tamanho_tipo IS NULL THEN
    RETURN false;
  END IF;
  -- produto comprado: a REF do card tem de ser a do produto (comparacao exata, '' e NULL iguais)
  IF coalesce(m.origem, 'interno') = 'revenda' AND EXISTS (SELECT 1 FROM public.produtos_acabados pa
                                                            WHERE pa.modelo_id = m.id AND nullif(pa.ref::text, '') IS DISTINCT FROM nullif(m.ref::text, '')) THEN
    RETURN false;
  END IF;
  IF coalesce(m.origem, 'interno') = 'importado' AND EXISTS (SELECT 1 FROM public.produtos_importados pi
                                                              WHERE pi.modelo_id = m.id AND nullif(pi.ref::text, '') IS DISTINCT FROM nullif(m.ref::text, '')) THEN
    RETURN false;
  END IF;
  -- o SKU "ate a cor" (Formato sem o tamanho) de cada cor, como o retrato o calcula
  SELECT tc.sku_config INTO v_skucfg FROM public.tenant_config tc WHERE tc.tenant_id = m.tenant_id;
  v_skucfg2 := public._sku_config_sem_tamanho(v_skucfg);
  SELECT coalesce(jsonb_object_agg(x.vkey::text, x.res), '{}'::jsonb) INTO v_skus_cor
    FROM (
      SELECT DISTINCT ON (va.vkey) va.vkey,
             public._sku_resolver(
               v_skucfg2, m.ref::text,
               CASE WHEN c2.id IS NULL THEN NULL ELSE jsonb_build_object('id', c2.id, 'nome', c2.nome, 'sigla', c2.sigla_sku) END,
               CASE WHEN a2.id IS NULL THEN NULL ELSE jsonb_build_object('id', a2.id, 'nome', a2.nome, 'sigla', a2.sigla_sku) END,
               NULL, m.tamanho_tipo, NULL,
               CASE WHEN coalesce(v_skucfg2 -> 'partes', '[]'::jsonb) ? 'fornecedor' THEN public._sku_fornecedor_modelo(m.id) ELSE NULL END) AS res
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
  -- a matriz cor x tamanho (so tamanho com grade > 0) tem de existir e cada linha precisa de: SKU gravado, SKU nao desatualizado (gravado automatico = o previsto) e SKU da cor calculavel
  RETURN (
    WITH s AS MATERIALIZED (
      SELECT k.variante_key, k.sku AS sku_previsto, sk.sku AS sku, sk.manual AS manual
        FROM public._skus_calc_ref_tipo(m.id, m.ref, m.tamanho_tipo) AS k
        LEFT JOIN public.modelo_skus sk ON sk.modelo_id = m.id AND sk.variante_key = k.variante_key AND sk.tamanho_key = k.tamanho_key
    )
    SELECT count(*) > 0 AND NOT coalesce(bool_or(
             nullif(btrim(coalesce(s.sku, '')), '') IS NULL
             OR (NOT coalesce(s.manual, false) AND nullif(btrim(coalesce(s.sku_previsto, '')), '') IS NOT NULL AND s.sku IS DISTINCT FROM s.sku_previsto)
             OR nullif(btrim(coalesce((v_skus_cor -> s.variante_key::text) ->> 'sku', '')), '') IS NULL
             OR jsonb_array_length(coalesce((v_skus_cor -> s.variante_key::text) -> 'faltas', '[]'::jsonb)) > 0), false)
      FROM s);
END
$function$;

-- public._obrig_cond_preco_custo(uuid): o custo PREVISTO do card (a mesma conta de _custo_unitario_modelos_core, por origem) maior que zero, SEM depender de login
CREATE OR REPLACE FUNCTION public._obrig_cond_preco_custo(_modelo_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(public._integracao_num(
           CASE WHEN coalesce(m.origem, 'interno') = 'revenda' AND pa.id IS NOT NULL
                  THEN coalesce(pa.valor_unitario, 0) * (1 - coalesce(pa.desconto_pct, 0) / 100.0)
                       + coalesce((SELECT sum(coalesce(me.custo_previsto, 0)) FROM public.modelo_etiquetas me WHERE me.modelo_id = m.id), 0)
                WHEN coalesce(m.origem, 'interno') = 'importado' AND pi.id IS NOT NULL
                  THEN coalesce(public._imp_custo_landed(pi.id), 0)
                ELSE coalesce(m.custo_peca_previsto, 0) END, 2) IS NOT NULL, false)
    FROM public.modelos m
    LEFT JOIN LATERAL (SELECT p.id, p.valor_unitario, p.desconto_pct FROM public.produtos_acabados p WHERE p.modelo_id = m.id ORDER BY p.id LIMIT 1) pa ON true
    LEFT JOIN LATERAL (SELECT p.id FROM public.produtos_importados p WHERE p.modelo_id = m.id ORDER BY p.id LIMIT 1) pi ON true
   WHERE m.id = _modelo_id;
$function$;

-- public._obrig_cond_cor(uuid,boolean): existe ao menos uma linha cor x tamanho (variante com grade > 0) e nenhuma sem cor base (_apelido falso; o mesmo do retrato da Integracao) ou sem apelido (_apelido verdadeiro; regra NOVA, a Integracao nao a confere)
CREATE OR REPLACE FUNCTION public._obrig_cond_cor(_modelo_id uuid, _apelido boolean)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH m AS (
    SELECT mo.id AS mid, coalesce(mo.origem, 'interno') AS morigem FROM public.modelos mo WHERE mo.id = _modelo_id
  ), va AS (
    SELECT public._sku_variante_key(vt.cor_id, vt.cor_apelido_id) AS vkey, mtv.ordem AS vordem, vt.cor_id AS vcor, vt.cor_apelido_id AS vapelido
      FROM m
      JOIN public.modelo_tecidos mt ON mt.modelo_id = m.mid AND mt.tipo = 'tecido' AND mt.numero = 1
      JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
      JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
     WHERE m.morigem = 'interno'
    UNION ALL
    SELECT public._sku_variante_key(pv.cor_id, pv.cor_apelido_id), pv.ordem, pv.cor_id, pv.cor_apelido_id
      FROM m
      JOIN public.produtos_acabados pa ON pa.modelo_id = m.mid
      JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
     WHERE m.morigem = 'revenda'
    UNION ALL
    SELECT public._sku_variante_key(iv.cor_id, iv.cor_apelido_id), iv.ordem, iv.cor_id, iv.cor_apelido_id
      FROM m
      JOIN public.produtos_importados pi ON pi.modelo_id = m.mid
      JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
     WHERE m.morigem = 'importado'
  ), vs AS (
    SELECT DISTINCT ON (va.vkey) va.vkey, va.vordem, va.vcor, va.vapelido
      FROM va
     ORDER BY va.vkey, va.vordem
  ), tam AS (
    SELECT va.vkey AS tvkey, e.key AS tkey
      FROM va
      JOIN public.modelo_grades g ON g.modelo_id = _modelo_id AND g.variante_numero = va.vordem
      CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(g.grades) = 'object' THEN g.grades ELSE '{}'::jsonb END) AS e
     GROUP BY va.vkey, e.key
    HAVING sum(CASE
                 WHEN jsonb_typeof(e.value) = 'number' THEN (e.value #>> '{}')::numeric
                 WHEN jsonb_typeof(e.value) = 'string' AND btrim(e.value #>> '{}') ~ '^[0-9]+(\.[0-9]+)?$'
                   THEN btrim(e.value #>> '{}')::numeric
                 ELSE 0
               END) > 0
  ), s AS (
    SELECT c.nome AS cor_nome, a.nome AS apelido_nome
      FROM vs
      JOIN tam ON tam.tvkey = vs.vkey
      LEFT JOIN public.cores c ON c.id = vs.vcor
      LEFT JOIN public.cores_apelido a ON a.id = vs.vapelido
  )
  SELECT count(*) > 0 AND NOT coalesce(bool_or(CASE WHEN coalesce(_apelido, false) THEN s.apelido_nome IS NULL ELSE s.cor_nome IS NULL END), false)
    FROM s;
$function$;

-- public._obrig_catalogo()
CREATE OR REPLACE FUNCTION public._obrig_catalogo()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT ARRAY[
    'categoria_definida', 'subcategoria1_definida', 'subcategoria2_definida', 'estilista_definido',
    'linha_definida', 'colecao_preenchida', 'subcolecao_preenchida', 'lancamento_semana_preenchido',
    'mes_definido', 'ano_definido', 'ncm_preenchido', 'titulo_pagina_preenchido',
    'keywords_preenchidas', 'descricao_produto_preenchida', 'peso_preenchido', 'dimensoes_preenchidas',
    'fornecedor_definido', 'tecido_planejado', 'preco_venda_preenchido', 'preco_atacado_preenchido',
    'preco_anterior_preenchido', 'data_lancamento_preenchida', 'data_lancamento_real_preenchida', 'servico_mo_preenchido',
    'modelista_definido', 'molde_preenchido', 'piloteiro_definido', 'data_desenho_tecnico',
    'data_aprovacao', 'grade_preenchida', 'grade_todas_variantes', 'tecido_com_variante',
    'aviamento_definido', 'insumo_definido', 'anexo_croqui', 'desenho_tecnico_anexado',
    'anexo_modelo', 'fotos_referencia_anexadas', 'ficha_medida_anexada',
    'ref_sku_definidos', 'preco_custo_calculado', 'cor_base_definida', 'cor_apelido_definida'
  ]::text[];
$function$;

-- public._obrig_unidades()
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
          ('col:tamanho_tipo', 'ref_sku_definidos'),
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
          ('pa:tamanho_tipo', 'ref_sku_definidos'),
          ('pa:valor_unitario', 'preco_custo_calculado'),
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
          ('pi:tamanho_tipo', 'ref_sku_definidos'),
          ('pi:transporte_m2', NULL),
          ('pi:valor_unitario', NULL),
          ('pi:valor_unitario_m1', 'preco_custo_calculado'),
          ('tab:modelo_aviamentos', 'aviamento_definido'),
          ('tab:modelo_colaboradores', 'modelista_definido'),
          ('tab:modelo_colaboradores', 'piloteiro_definido'),
          ('tab:modelo_etiquetas', 'insumo_definido'),
          ('tab:modelo_grades', 'grade_preenchida'),
          ('tab:modelo_grades', 'grade_todas_variantes'),
          ('tab:modelo_grades', 'ref_sku_definidos'),
          ('tab:modelo_grades', 'cor_base_definida'),
          ('tab:modelo_grades', 'cor_apelido_definida'),
          ('tab:modelo_servico_mo', 'servico_mo_preenchido'),
          ('tab:modelo_tecidos', 'fornecedor_definido'),
          ('tab:modelo_tecidos', 'tecido_planejado'),
          ('tab:modelo_tecidos', 'grade_todas_variantes'),
          ('tab:modelo_tecidos', 'tecido_com_variante'),
          ('tab:modelo_tecidos', 'ref_sku_definidos'),
          ('tab:modelo_tecidos', 'cor_base_definida'),
          ('tab:modelo_tecidos', 'cor_apelido_definida'),
          ('tab:produto_acabado_variantes', 'ref_sku_definidos'),
          ('tab:produto_acabado_variantes', 'cor_base_definida'),
          ('tab:produto_acabado_variantes', 'cor_apelido_definida'),
          ('tab:produto_importado_variantes', 'ref_sku_definidos'),
          ('tab:produto_importado_variantes', 'cor_base_definida'),
          ('tab:produto_importado_variantes', 'cor_apelido_definida')
        ) AS v(u, c)
       GROUP BY v.u
    ) g;
$function$;

-- public._obrig_colunas_efetivas(uuid,boolean,text[])
CREATE OR REPLACE FUNCTION public._obrig_colunas_efetivas(_tenant uuid, _comprado boolean, _fluxo text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH cfg AS MATERIALIZED (
    SELECT public._obrig_cfg(_tenant) AS j
  ), fl AS (
    SELECT coalesce(_fluxo, public._kanban_fluxo(
             jsonb_build_object('status_kanban', tc.status_kanban, 'revenda_kanban_colunas', tc.revenda_kanban_colunas),
             coalesce(_comprado, false))) AS f
      FROM (SELECT 1) AS um
      LEFT JOIN public.tenant_config tc ON tc.tenant_id = _tenant
  ), rb AS (
    -- as colunas do quadro com a posicao (so quando a loja liberou REF / SKU): a REF so nasce a partir da coluna ref_exibir_status (a mesma conta do gate da REF)
    SELECT r.ord, r.key
      FROM cfg, public._kanban_status_rows(_tenant) AS r
     WHERE (cfg.j -> 'permitidos') ? 'ref_sku_definidos'
  ), ro AS (
    SELECT coalesce((SELECT min(rb.ord) FROM rb WHERE rb.key = coalesce(nullif(btrim((SELECT tc.ref_exibir_status FROM public.tenant_config tc WHERE tc.tenant_id = _tenant)), ''), 'aprovado')),
                    (SELECT min(rb.ord) FROM rb WHERE rb.key = 'aprovado')) AS ord
  ), rf AS (
    -- a 1a coluna do fluxo deste kanban em que a REF ja existe (nula = a REF nunca nasce neste fluxo: REF / SKU nao e exigido)
    SELECT (SELECT u.k FROM fl, unnest(fl.f) WITH ORDINALITY AS u(k, n)
             WHERE (SELECT min(rb.ord) FROM rb WHERE rb.key = u.k) >= ro.ord
             ORDER BY u.n LIMIT 1) AS col
      FROM ro
  )
  SELECT coalesce(jsonb_object_agg(k.k, to_jsonb(
           CASE WHEN k.k = 'ref_sku_definidos' AND array_position(fl.f, rf.col) > array_position(fl.f, public._kanban_norm(e.v))
                THEN rf.col ELSE public._kanban_norm(e.v) END)), '{}'::jsonb)
    FROM cfg, fl, rf, unnest(public._obrig_catalogo()) AS k(k),
         LATERAL (SELECT coalesce(cfg.j -> 'colunas' -> CASE WHEN coalesce(_comprado, false) THEN 'comprado' ELSE 'proprio' END ->> k.k,
                                  cfg.j -> 'inicio' ->> CASE WHEN coalesce(_comprado, false) THEN 'comprado' ELSE 'proprio' END) AS v) e
   WHERE (cfg.j -> 'permitidos') ? k.k
     AND e.v IS NOT NULL
     AND (NOT coalesce(_comprado, false) OR k.k <> ALL (public._obrig_na_comprado()))
     AND public._kanban_norm(e.v) = ANY (fl.f)
     AND (k.k <> 'ref_sku_definidos' OR rf.col IS NOT NULL);
$function$;

-- public._avaliar_condicoes_kanban_core(uuid,uuid[])
CREATE OR REPLACE FUNCTION public._avaliar_condicoes_kanban_core(_tenant uuid, _ids uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_object_agg(m.id::text, (jsonb_build_object(
    -- Planejamento (35 chaves = 70 args)
    'categoria_definida', m.categoria_principal_id is not null,
    'subcategoria1_definida', m.subcategoria1_id is not null,
    'subcategoria2_definida', m.subcategoria2_id is not null,
    'estilista_definido', m.estilista_id is not null,
    'linha_definida', m.linha_id is not null,
    'colecao_preenchida', (coalesce(btrim(m.colecao),'') <> '' OR m.colecao_id IS NOT NULL),  -- [modularidade P12] texto OU colecao do OTB
    'subcolecao_preenchida', btrim(coalesce(m.subcolecao, '')) <> '',
    'lancamento_semana_preenchido', btrim(coalesce(m.semana, '')) <> '',
    'mes_definido', m.mes_id is not null,
    'ano_definido', m.ano_id is not null,
    'ncm_preenchido', btrim(coalesce(m.ncm, '')) <> '',
    'titulo_pagina_preenchido', btrim(coalesce(m.titulo_pagina, '')) <> '',
    'keywords_preenchidas', btrim(coalesce(m.keywords, '')) <> '',
    'descricao_produto_preenchida', btrim(coalesce(m.descricao_produto, '')) <> '',
    'peso_preenchido', coalesce(m.peso_kg, 0) > 0,
    'dimensoes_preenchidas', (coalesce(m.comprimento_cm, 0) > 0 and coalesce(m.largura_cm, 0) > 0 and coalesce(m.altura_cm, 0) > 0),
    'lacrado_fechado', coalesce(m.lacrado, false),
    'fornecedor_definido', public._sku_fornecedor_modelo(m.id) is not null,
    'ref_preenchida', btrim(coalesce(m.ref, '')) <> '',
    'skus_gerados', exists (select 1 from public.modelo_skus ms where ms.modelo_id = m.id and btrim(coalesce(ms.sku, '')) <> ''),
    'tecido_planejado', coalesce(array_length(m.tecidos_planejados, 1), 0) > 0,
    'ordem_criacao_enviada', coalesce(m.ordem_criacao_enviada, false),
    'preco_venda_preenchido', coalesce(m.preco_venda, 0) > 0,
    'preco_atacado_preenchido', coalesce(m.preco_atacado, 0) > 0,
    'preco_anterior_preenchido', coalesce(m.preco_anterior, 0) > 0,
    'custo_fechado', m.custo_fechado_em is not null,
    'preco_varejo_fechado', m.preco_varejo_fechado_em is not null,
    'preco_atacado_fechado', m.preco_atacado_fechado_em is not null,
    'data_lancamento_preenchida', m.data_lancamento is not null,
    'data_lancamento_real_preenchida', m.data_lancamento_real is not null,
    'lancado', coalesce(m.lancado, false),
    -- Producao / Servicos (Aprovacao de custo & Peca teste — modulo Planejamento)
    'servico_aprovado', coalesce(m.custo_terceirizados_aprovado, false),
    -- Variantes de gatilho de "Aprovacao de custo" (Fase 3B): olham DIRETO modelo_servico_mo.
    -- DECIDIDO: nenhuma linha pendente (aprovado IS NULL). Vacuosamente true sem linhas
    -- (paridade com servico_aprovado). PREENCHIDO: >=1 linha com valor > 0 (false sem linhas).
    'servico_mo_decidido', not exists (
      select 1 from modelo_servico_mo mm where mm.modelo_id = m.id and mm.aprovado is null),
    'servico_mo_preenchido', exists (
      select 1 from modelo_servico_mo mm where mm.modelo_id = m.id and coalesce(mm.valor, 0) > 0),
    -- [urg r9c] Peca teste aprovada (P-310 A + P-319 A): TODA linha de M.O. cujo tipo (da loja) exige peca teste tem a M.O. APROVADA
    -- e a peca teste APROVADA pelo predicado unico _peca_teste_aprovada (193000: tentativa ATUAL aprovada E fornecedor congelado na
    -- decisao = o fornecedor ATUAL da linha). Sem linha exigindo = cumprido (vacuo). Nao exige modulo; revenda/importado: disponivel.
    'peca_teste_aprovada', not exists (
      select 1 from modelo_servico_mo pm
      join categorias_terceirizado pc on pc.id = pm.categoria_terceirizado_id and pc.tenant_id = m.tenant_id and pc.exige_peca_teste
      where pm.modelo_id = m.id
        and (pm.aprovado is not true
             or not public._peca_teste_aprovada(pm.id, pm.categoria_terceirizado_id, pm.empresa_id)))
  ) || jsonb_build_object(
    -- Desenvolvimento (17 chaves) + CAD (1) + Explosao (2) + Servicos (2) + CQ (3) + Direcionamento (1) = 26 chaves (52 args)
    'modelista_definido', exists (select 1 from public.modelo_colaboradores mc where mc.modelo_id = m.id and mc.tipo = 'modelista'),  -- [equipe dinamica] conta pelo TIPO, sem exigir colaborador
    'molde_preenchido', btrim(coalesce(m.molde, '')) <> '',
    'piloteiro_definido', exists (select 1 from public.modelo_colaboradores mc where mc.modelo_id = m.id and mc.tipo = 'piloteiro'),  -- [equipe dinamica] conta pelo TIPO, sem exigir colaborador
    'data_desenho_tecnico', m.data_desenho_tecnico is not null,
    'data_aprovacao', m.data_aprovacao is not null,
    'grade_preenchida', coalesce((select sum(g.grade_total) from modelo_grades g where g.modelo_id = m.id), 0) > 0,
    'grade_todas_variantes', (
      with vc as (
        select count(*) as n
        from modelo_tecidos mt
        join modelo_tecido_variantes mtv on mtv.modelo_tecido_id = mt.id
        where mt.modelo_id = m.id and mt.tipo = 'tecido' and mt.numero = 1
          and mtv.variante_tecido_id is not null
      )
      select vc.n > 0 and vc.n = (
        select count(distinct g.variante_numero)
        from modelo_grades g
        where g.modelo_id = m.id and coalesce(g.grade_total,0) > 0
          and g.variante_numero between 1 and vc.n
      )
      from vc),
    'tecido_com_variante', exists (
      select 1 from modelo_tecidos mt
      join modelo_tecido_variantes mtv on mtv.modelo_tecido_id = mt.id
      where mt.modelo_id = m.id and mt.tipo = 'tecido'),
    'aviamento_definido', exists (select 1 from modelo_aviamentos ma where ma.modelo_id = m.id and ma.aviamento_id is not null),
    'insumo_definido', exists (select 1 from public.modelo_etiquetas me where me.modelo_id = m.id),
    'anexo_croqui', coalesce(m.croqui_url, '') <> '',
    'desenho_tecnico_anexado', coalesce(m.desenho_tecnico_url, '') <> '',
    'anexo_modelo', coalesce(array_length(m.fotos_modelo, 1), 0) > 0,
    'fotos_referencia_anexadas', coalesce(array_length(m.fotos_referencia, 1), 0) > 0,
    'ficha_medida_anexada', coalesce(m.ficha_medida_url, '') <> '',
    'shooting_feito', exists (
      select 1 from public.cad cd
      join public.controle_qualidade cq on cq.cad_id = cd.id
      where cd.modelo_id = m.id
        and jsonb_typeof(cq.shooting_variantes) = 'object'
        and exists (
          select 1 from jsonb_each(cq.shooting_variantes) kv
          where jsonb_typeof(kv.value) = 'object'
            and (kv.value -> 'foto') = 'true'::jsonb
        )),
    'enviado_cad', coalesce(m.enviado_cad, false),
    -- CAD
    'cad_preenchido', exists (
      select 1
      from cad c
      join cad_tecidos ct on ct.cad_id = c.id
      join cad_tecido_variantes ctv on ctv.cad_tecido_id = ct.id
      where c.modelo_id = m.id
        and (coalesce(ct.tamanho_folha, 0) > 0
             or coalesce(ctv.quantidade_folhas, 0) > 0
             or coalesce(ctv.metragem_planejada, 0) > 0)
    ),
    -- Enviado para PCP = saiu da Explosao (cad.enviado_corte). Revenda satisfaz ao Enviar para PCP.
    'enviado_para_pcp', exists (select 1 from cad c where c.modelo_id = m.id and coalesce(c.enviado_corte, false)),
    -- Separar/Enviar preenchido: metragem (tecido) OU qtd a separar (aviamento) OU qtd a enviar
    -- (etiqueta/insumo) > 0 na Explosao. Revenda tem etiqueta (cad_etiquetas) -> satisfaz por ela.
    'separar_enviar_preenchido', (
      exists (
        select 1 from cad c
        join cad_tecidos ct on ct.cad_id = c.id
        join cad_tecido_variantes ctv on ctv.cad_tecido_id = ct.id
        where c.modelo_id = m.id and coalesce(ctv.metragem_enviada, 0) > 0)
      or exists (
        select 1 from cad c
        join cad_aviamentos ca on ca.cad_id = c.id
        where c.modelo_id = m.id and coalesce(ca.quantidade_separar, 0) > 0)
      or exists (
        select 1 from cad c
        join cad_etiquetas ce on ce.cad_id = c.id
        where c.modelo_id = m.id and coalesce(ce.quantidade_enviar, 0) > 0)
    ),
    -- Servicos
    'servico_finalizado', (
      select count(*) filter (where coalesce(pt.ativo, true)) > 0
         and count(*) filter (where coalesce(pt.ativo, true) and not (
              pt.data_entregue is not null and coalesce(pt.quantidade_enviada, 0) > 0
              and (coalesce(pt.quantidade_recebida, 0) > 0 or coalesce(pt.quantidade_defeito, 0) > 0)
            )) = 0
      from producao_terceirizados pt join cad c on c.id = pt.cad_id
      where c.modelo_id = m.id),
    'grade_cortada_lancada', exists (
      select 1
      from cad c
      join producao_terceirizados pt on pt.id = public._resolver_fonte_confeccao(c.id)
      join lateral jsonb_path_query(coalesce(pt.grade_detalhe, '{}'::jsonb), '$.*.*') cell on true
      where c.modelo_id = m.id
        and coalesce((cell->>'cortada')::numeric, 0) > 0
    ),
    'direcionamento_feito', exists (select 1 from cad c where c.modelo_id = m.id and c.direcionamento_confirmado_at is not null),
    -- CQ
    'cq_confirmado', exists (select 1 from cad c join controle_qualidade cq on cq.cad_id = c.id where c.modelo_id = m.id and cq.status = 'confirmado'),
    'cq_pos_confirmado', exists (select 1 from cad c join controle_qualidade cq on cq.cad_id = c.id where c.modelo_id = m.id and cq.status_pos = 'confirmado'),
    -- leves L3 kanban #11: bool_or (agregado) - modelo com 2+ CADs (legado) nao derruba mais o lote inteiro.
    'cq_liberado', coalesce((select bool_or(public._cq_liberado(c.id)) from cad c where c.modelo_id = m.id), false)
  ) || z.na || case when coalesce(m.origem, 'interno') in ('revenda', 'importado') then c_na.na else '{}'::jsonb end
    -- [obrig 999600] as 4 condicoes dos campos obrigatorios que a Integracao tambem exige: so quando a loja as liberou (lista do super admin), porque cada uma custa uma leitura por card; fora disso a chave nem aparece
    || (case when 'ref_sku_definidos' = any (op.campos) then jsonb_build_object('ref_sku_definidos', public._obrig_cond_ref_sku(m.id)) else '{}'::jsonb end)
    || (case when 'preco_custo_calculado' = any (op.campos) then jsonb_build_object('preco_custo_calculado', public._obrig_cond_preco_custo(m.id)) else '{}'::jsonb end)
    || (case when 'cor_base_definida' = any (op.campos) then jsonb_build_object('cor_base_definida', public._obrig_cond_cor(m.id, false)) else '{}'::jsonb end)
    || (case when 'cor_apelido_definida' = any (op.campos) then jsonb_build_object('cor_apelido_definida', public._obrig_cond_cor(m.id, true)) else '{}'::jsonb end)
  )), '{}'::jsonb)
  from modelos m
  -- [modularidade P-254 A] condicao cujo modulo a LOJA nao tem "nao se aplica" = satisfeita (derivacao, cascata, guarda,
  -- previa e a tela leem este mapa). Mapa: _kanban_cond_modulos() (espelho de `requer` no catalogo TS).
  cross join (select public._kanban_cond_na(_tenant) as na) z
  -- [deploy-d item 3] condicao inexistente em produtos comprados (PA/PI) "nao se aplica" = satisfeita.
  cross join (select coalesce(jsonb_object_agg(k, true), '{}'::jsonb) as na from unnest(public._kanban_cond_na_comprado()) as k) c_na
  -- [obrig 999600] as chaves que a loja liberou em tenant_config_obrig_permitidos
  cross join (select coalesce((select p.campos from public.tenant_config_obrig_permitidos p where p.tenant_id = _tenant), '{}'::text[]) as campos) op
  where m.tenant_id = _tenant and m.id = any(_ids);
$function$;

-- public._obrig_veredito(text[],jsonb,text[],boolean): o ponto unico do que conta no SALVAR (as 2 condicoes derivadas ficam de fora; o ACL fica como esta)
CREATE OR REPLACE FUNCTION public._obrig_veredito(_exigidos text[], _depois jsonb, _unidades text[], _regra3 boolean)
 RETURNS text[]
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_dep    jsonb := CASE WHEN jsonb_typeof(_depois) = 'object' THEN _depois ELSE '{}'::jsonb END;
  -- as 2 condicoes DERIVADAS (ninguem as digita: o sistema as calcula depois do Salvar) nao contam no Salvar: ficam de fora dos exigidos em toda regra abaixo e na lista devolvida.
  -- Continuam valendo ao SAIR da coluna e nos envios (conta propria, que nao passa por aqui).
  v_ex     text[] := ARRAY(SELECT e.k FROM unnest(coalesce(_exigidos, '{}'::text[])) AS e(k)
                            WHERE e.k IS NOT NULL AND e.k <> ALL (ARRAY['ref_sku_definidos', 'preco_custo_calculado']));
  v_un     jsonb := public._obrig_unidades();
  v_vazios text[];
BEGIN
  v_vazios := ARRAY(
    SELECT x.k
      FROM (SELECT DISTINCT e.k FROM unnest(v_ex) AS e(k)) x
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
                 WHERE c.c = ANY (v_ex) AND (v_dep -> c.c) = 'true'::jsonb)) THEN
    RETURN '{}'::text[];
  END IF;
  -- 4. senao: recusa, com todos os exigidos vazios
  RETURN v_vazios;
END
$function$;

-- public._auditoria_dados_mascarados: o texto da 650000 + a pseudo-tabela '_obrig_json' (so o mapa obrig_colunas da config da loja) e a isencao das 4 chaves; o resto, byte a byte, igual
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
  v_oc constant jsonb := '{"de":null,"para":null,"oculto":true}'::jsonb;
  v_t text;
  v_tr text;
BEGIN
  -- Esconde os VALORES sensiveis do de->para (e da ficha do excluido: mesmo formato). A chave fica; o valor vira {"de":null,"para":null,"oculto":true}. Tres crivos:
  --   1. NOME (_auditoria_campo_sensivel): palavra de dinheiro na chave, em qualquer nivel;
  --   2. NUMERO e JSON no 1o nivel (a chave do registro): so passam se a chave esta na LISTA PERMITIDA (_auditoria_numjson_ok); numero ou JSON de chave desconhecida = some;
  --   3. TEXTO (qualquer nivel): o dinheiro escrito dentro do texto sai (_auditoria_sem_valor).
  -- Objetos e listas aninhados passam pelo mesmo crivo (o par {"de":..,"para":..} nao e chave de negocio). Forma desconhecida = some (fail closed). Pura.
  -- A LISTA FECHADA das tabelas de dinheiro vale so para a chave do registro (1o nivel): uma coluna JSON que esta na lista permitida (grade_detalhe, parcelas de entrega, NFs, plano de rolos) ja foi aprovada
  -- por inteiro, e as chaves de DENTRO dela (id de variante, tamanho, enviada, recebida, url) nao sao colunas. Dentro, so a palavra de dinheiro no nome esconde (preco, valor, custo...).
  IF _dados IS NULL THEN
    RETURN NULL;
  END IF;
  IF _nivel >= 6 THEN
    RETURN v_oc;
  END IF;
  v_t := CASE WHEN _nivel > 0 AND (_tabela IN ('parcelas', 'parcelas_servico', 'modelo_servico_mo', 'producao_terceirizados') OR starts_with(_tabela, 'ocs_')) THEN '_json' ELSE _tabela END;
  IF jsonb_typeof(_dados) = 'array' THEN
    SELECT coalesce(jsonb_agg(CASE jsonb_typeof(e.v)
                                WHEN 'object' THEN public._auditoria_dados_mascarados(_tabela, e.v, _nivel + 1)
                                WHEN 'array' THEN public._auditoria_dados_mascarados(_tabela, e.v, _nivel + 1)
                                WHEN 'string' THEN to_jsonb(public._auditoria_sem_valor(e.v #>> '{}'))
                                ELSE e.v END ORDER BY e.o), '[]'::jsonb)
      INTO v_out
      FROM jsonb_array_elements(_dados) WITH ORDINALITY AS e(v, o);
    RETURN v_out;
  END IF;
  IF jsonb_typeof(_dados) <> 'object' THEN
    RETURN v_oc;
  END IF;
  FOR v_k, v_v IN SELECT j.key, j.value FROM jsonb_each(_dados) AS j LOOP
    -- Campos obrigatorios (999600): dentro do mapa campo -> coluna (SO a coluna do 1o nivel `obrig_colunas` da tabela da config da loja) o nome do campo e configuracao, nao valor de custo: a recursao desce com a
    -- tabela '_obrig_json' e, SO ali e so abaixo do 1o nivel, as 4 chaves do catalogo com palavra de dinheiro no nome deixam de ser escondidas. Qualquer outra chave, coluna ou tabela segue o crivo por nome de sempre.
    v_tr := CASE WHEN _nivel = 0 AND _tabela = 'tenant_config' AND v_k = 'obrig_colunas' THEN '_obrig_json' ELSE _tabela END;
    IF public._auditoria_campo_sensivel(v_t, v_k) AND NOT (_tabela = '_obrig_json' AND _nivel > 0 AND v_k = ANY (ARRAY['preco_venda_preenchido', 'preco_atacado_preenchido', 'preco_anterior_preenchido', 'preco_custo_calculado'])) THEN
      v_out := v_out || jsonb_build_object(v_k, v_oc);
    ELSIF _nivel = 0
          AND (jsonb_path_exists(v_v, 'strict $.** ? (@.type() == "number")')
               OR jsonb_typeof(v_v) = 'array'
               OR (jsonb_typeof(v_v) = 'object' AND EXISTS (SELECT 1 FROM jsonb_each(v_v) AS e WHERE jsonb_typeof(e.value) IN ('object', 'array'))))
          AND NOT public._auditoria_numjson_ok(_tabela, v_k) THEN
      v_out := v_out || jsonb_build_object(v_k, v_oc);
    ELSIF jsonb_typeof(v_v) = 'object' THEN
      IF v_v <> '{}'::jsonb AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys(v_v) AS k WHERE k NOT IN ('de', 'para')) THEN
        v_x := '{}'::jsonb;
        IF v_v ? 'de' THEN
          v_x := v_x || jsonb_build_object('de', CASE jsonb_typeof(v_v -> 'de')
                                                    WHEN 'object' THEN public._auditoria_dados_mascarados(v_tr, v_v -> 'de', _nivel + 1)
                                                    WHEN 'array' THEN public._auditoria_dados_mascarados(v_tr, v_v -> 'de', _nivel + 1)
                                                    WHEN 'string' THEN to_jsonb(public._auditoria_sem_valor(v_v ->> 'de'))
                                                    ELSE v_v -> 'de' END);
        END IF;
        IF v_v ? 'para' THEN
          v_x := v_x || jsonb_build_object('para', CASE jsonb_typeof(v_v -> 'para')
                                                      WHEN 'object' THEN public._auditoria_dados_mascarados(v_tr, v_v -> 'para', _nivel + 1)
                                                      WHEN 'array' THEN public._auditoria_dados_mascarados(v_tr, v_v -> 'para', _nivel + 1)
                                                      WHEN 'string' THEN to_jsonb(public._auditoria_sem_valor(v_v ->> 'para'))
                                                      ELSE v_v -> 'para' END);
        END IF;
        v_out := v_out || jsonb_build_object(v_k, v_x);
      ELSE
        v_out := v_out || jsonb_build_object(v_k, public._auditoria_dados_mascarados(v_tr, v_v, _nivel + 1));
      END IF;
    ELSIF jsonb_typeof(v_v) = 'array' THEN
      v_out := v_out || jsonb_build_object(v_k, public._auditoria_dados_mascarados(v_tr, v_v, _nivel + 1));
    ELSIF jsonb_typeof(v_v) = 'string' THEN
      v_out := v_out || jsonb_build_object(v_k, to_jsonb(public._auditoria_sem_valor(v_v #>> '{}')));
    ELSE
      v_out := v_out || jsonb_build_object(v_k, v_v);
    END IF;
  END LOOP;
  RETURN v_out;
END
$function$;

-- public._corvo_mapa_permissao: o texto da 910000 + as linhas das 4 chaves da Integracao no fim da lista
CREATE OR REPLACE FUNCTION public._corvo_mapa_permissao()
 RETURNS TABLE(condicao text, variante text, perna text, pagina text)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT v.condicao, v.variante, v.perna, v.pagina
    FROM (VALUES
      ('categoria_definida', '', 'qualquer', 'criacao_planejamento'),
      ('categoria_definida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('subcategoria1_definida', '', 'qualquer', 'criacao_planejamento'),
      ('subcategoria1_definida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('subcategoria2_definida', '', 'qualquer', 'criacao_planejamento'),
      ('subcategoria2_definida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('estilista_definido', '', 'qualquer', 'criacao_planejamento'),
      ('estilista_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('linha_definida', '', 'qualquer', 'criacao_planejamento'),
      ('linha_definida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('colecao_preenchida', '', 'qualquer', 'criacao_planejamento'),
      ('colecao_preenchida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('subcolecao_preenchida', '', 'qualquer', 'criacao_planejamento'),
      ('subcolecao_preenchida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('lancamento_semana_preenchido', '', 'qualquer', 'criacao_planejamento'),
      ('lancamento_semana_preenchido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('mes_definido', '', 'qualquer', 'criacao_planejamento'),
      ('mes_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('ano_definido', '', 'qualquer', 'criacao_planejamento'),
      ('ano_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('keywords_preenchidas', '', 'qualquer', 'criacao_planejamento'),
      ('keywords_preenchidas', '', 'qualquer', 'criacao_desenvolvimento'),
      ('fornecedor_definido', '', 'qualquer', 'criacao_planejamento'),
      ('fornecedor_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('anexo_croqui', '', 'qualquer', 'criacao_planejamento'),
      ('anexo_croqui', '', 'qualquer', 'criacao_desenvolvimento'),
      ('desenho_tecnico_anexado', '', 'qualquer', 'criacao_planejamento'),
      ('desenho_tecnico_anexado', '', 'qualquer', 'criacao_desenvolvimento'),
      ('anexo_modelo', '', 'qualquer', 'criacao_planejamento'),
      ('anexo_modelo', '', 'qualquer', 'criacao_desenvolvimento'),
      ('fotos_referencia_anexadas', '', 'qualquer', 'criacao_planejamento'),
      ('fotos_referencia_anexadas', '', 'qualquer', 'criacao_desenvolvimento'),
      ('__sheet_compartilhado', '', 'qualquer', 'criacao_planejamento'),
      ('__sheet_compartilhado', '', 'qualquer', 'criacao_desenvolvimento'),
      ('tecido_planejado', '', 'qualquer', 'criacao_desenvolvimento'),
      ('tecido_com_variante', '', 'qualquer', 'criacao_desenvolvimento'),
      ('aviamento_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('insumo_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('grade_preenchida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('grade_todas_variantes', '', 'qualquer', 'criacao_desenvolvimento'),
      ('cad_preenchido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('modelista_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('molde_preenchido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('ref_preenchida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('piloteiro_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('data_desenho_tecnico', '', 'qualquer', 'criacao_desenvolvimento'),
      ('data_aprovacao', '', 'qualquer', 'criacao_desenvolvimento'),
      ('ficha_medida_anexada', '', 'qualquer', 'criacao_desenvolvimento'),
      ('enviado_cad', '', 'qualquer', 'criacao_desenvolvimento'),
      ('__sheet_dev', '', 'qualquer', 'criacao_desenvolvimento'),
      ('ordem_criacao_enviada', '', 'qualquer', 'criacao_planejamento'),
      ('data_lancamento_preenchida', '', 'qualquer', 'criacao_planejamento'),
      ('data_lancamento_real_preenchida', '', 'qualquer', 'criacao_planejamento'),
      ('ncm_preenchido', '', 'qualquer', 'criacao_planejamento'),
      ('titulo_pagina_preenchido', '', 'qualquer', 'criacao_planejamento'),
      ('descricao_produto_preenchida', '', 'qualquer', 'criacao_planejamento'),
      ('peso_preenchido', '', 'qualquer', 'criacao_planejamento'),
      ('dimensoes_preenchidas', '', 'qualquer', 'criacao_planejamento'),
      ('skus_gerados', '', 'qualquer', 'criacao_planejamento'),
      ('__sheet_plan', '', 'qualquer', 'criacao_planejamento'),
      ('shooting_feito', '', 'qualquer', 'criacao_planejamento'),
      ('shooting_feito', '', 'qualquer', 'producao_lancamentos'),
      ('lancado', '', 'qualquer', 'criacao_planejamento'),
      ('lancado', '', 'qualquer', 'producao_lancamentos'),
      ('lancado', '', 'ver_qualquer', 'criacao_planejamento'),
      ('preco_venda_preenchido', '', 'todas', 'criacao_planejamento:preco_venda'),
      ('preco_venda_preenchido', '', 'todas', 'criacao_planejamento'),
      ('preco_anterior_preenchido', '', 'todas', 'criacao_planejamento:preco_venda'),
      ('preco_anterior_preenchido', '', 'todas', 'criacao_planejamento'),
      ('preco_atacado_preenchido', '', 'todas', 'criacao_planejamento:preco_atacado'),
      ('preco_atacado_preenchido', '', 'todas', 'criacao_planejamento'),
      ('custo_fechado', '', 'todas', 'criacao_planejamento:fechar_custo'),
      ('custo_fechado', '', 'todas', 'criacao_planejamento'),
      ('preco_varejo_fechado', '', 'todas', 'criacao_planejamento:fechar_preco'),
      ('preco_varejo_fechado', '', 'todas', 'criacao_planejamento'),
      ('preco_atacado_fechado', '', 'todas', 'criacao_planejamento:fechar_preco'),
      ('preco_atacado_fechado', '', 'todas', 'criacao_planejamento'),
      ('lacrado_fechado', '', 'todas', 'criacao_planejamento:fechar_lacrado'),
      ('lacrado_fechado', '', 'todas', 'criacao_planejamento'),
      ('servico_mo_preenchido', '', 'todas', 'criacao_planejamento'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'criacao_planejamento:custos'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'criacao_desenvolvimento:custos'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'producao_terceirizados:precos'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'dashboard_custos'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'dashboard_comercial'),
      ('servico_aprovado', '', 'qualquer', 'producao_servico_aprovacao'),
      ('servico_mo_decidido', '', 'qualquer', 'producao_servico_aprovacao'),
      ('servico_aprovado', '', 'ver_qualquer', 'criacao_planejamento'),
      ('servico_aprovado', '', 'ver_qualquer', 'criacao_desenvolvimento'),
      ('servico_mo_decidido', '', 'ver_qualquer', 'criacao_planejamento'),
      ('servico_mo_decidido', '', 'ver_qualquer', 'criacao_desenvolvimento'),
      ('peca_teste_aprovada', '', 'qualquer', 'criacao_planejamento:peca_teste'),
      ('enviado_para_pcp', '', 'qualquer', 'producao_explosao'),
      ('separar_enviar_preenchido', '', 'qualquer', 'producao_explosao'),
      ('servico_finalizado', '', 'qualquer', 'producao_terceirizados'),
      ('grade_cortada_lancada', '', 'qualquer', 'producao_terceirizados'),
      ('cq_confirmado', '', 'qualquer', 'producao_cq'),
      ('cq_pos_confirmado', '', 'qualquer', 'producao_cq'),
      ('cq_liberado', '', 'qualquer', 'producao_cq'),
      ('direcionamento_feito', '', 'qualquer', 'producao_direcionamento'),
      ('grade_preenchida', 'revenda', 'qualquer', 'criacao_planejamento'),
      ('grade_preenchida', 'revenda', 'qualquer', 'criacao_desenvolvimento'),
      ('grade_todas_variantes', 'revenda', 'qualquer', 'criacao_planejamento'),
      ('grade_todas_variantes', 'revenda', 'qualquer', 'criacao_desenvolvimento'),
      ('colecao_preenchida', 'sem_otb', 'qualquer', 'criacao_planejamento'),
      ('ref_sku_definidos', '', 'qualquer', 'criacao_planejamento'),
      ('ref_sku_definidos', '', 'qualquer', 'criacao_desenvolvimento'),
      ('preco_custo_calculado', '', 'todas', 'criacao_planejamento'),
      ('preco_custo_calculado', '', 'ver_qualquer', 'criacao_planejamento:custos'),
      ('preco_custo_calculado', '', 'ver_qualquer', 'criacao_desenvolvimento:custos'),
      ('preco_custo_calculado', '', 'ver_qualquer', 'producao_terceirizados:precos'),
      ('preco_custo_calculado', '', 'ver_qualquer', 'dashboard_custos'),
      ('preco_custo_calculado', '', 'ver_qualquer', 'dashboard_comercial'),
      ('cor_base_definida', '', 'qualquer', 'cadastro_tecidos'),
      ('cor_apelido_definida', '', 'qualquer', 'cadastro_tecidos'),
      ('cor_base_definida', 'revenda', 'qualquer', 'criacao_produto_acabado'),
      ('cor_base_definida', 'revenda', 'qualquer', 'criacao_produto_importado'),
      ('cor_apelido_definida', 'revenda', 'qualquer', 'criacao_produto_acabado'),
      ('cor_apelido_definida', 'revenda', 'qualquer', 'criacao_produto_importado')
    ) AS v(condicao, variante, perna, pagina)
$function$;

REVOKE EXECUTE ON FUNCTION public._obrig_cond_ref_sku(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_cond_preco_custo(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_cond_cor(uuid, boolean) FROM PUBLIC, anon, authenticated;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.depois FROM (VALUES
      ('public._obrig_catalogo()', 'fc4331d75a61e2de4fc4aede4bc9746c'),
      ('public._obrig_unidades()', '7177f0b4d5ac582d2095535f6730c778'),
      ('public._obrig_colunas_efetivas(uuid,boolean,text[])', 'b7553bb9aabdc9d9fe94463775c54145'),
      ('public._avaliar_condicoes_kanban_core(uuid,uuid[])', 'bd6b4dcc35ccde8e0d3981f97f341f93'),
      ('public._obrig_veredito(text[],jsonb,text[],boolean)', '775581463c28d54c8da2eb73afdc14e9'),
      ('public._auditoria_dados_mascarados(text,jsonb,integer)', '52a47dcb819d00760aeb7edc207ca3ac'),
      ('public._corvo_mapa_permissao()', 'e898ff8e56a713f43c57f321d782c492'),
      ('public._obrig_cond_ref_sku(uuid)', '924d9e11debc484049b708cb533afc4a'),
      ('public._obrig_cond_preco_custo(uuid)', '318976348a4fb4bbe77e02aae3f96cc4'),
      ('public._obrig_cond_cor(uuid,boolean)', '656847f16c27ffcf26b0ed9f15f33365')
    ) AS x(sig, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig9996_pos: % nao ficou no texto esperado (md5 %)', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF coalesce((SELECT string_agg(p.proname || ':' || coalesce(p.proacl::text, ''), ';' ORDER BY p.proname)
                 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['_obrig_catalogo', '_obrig_unidades', '_obrig_colunas_efetivas', '_avaliar_condicoes_kanban_core', '_obrig_veredito', '_auditoria_dados_mascarados', '_corvo_mapa_permissao'])), '')
     IS DISTINCT FROM current_setting('app.obrig9996_acl', true) THEN
    RAISE EXCEPTION 'obrig9996_pos: o ACL de alguma das 5 funcoes mudou' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('authenticated', 'public._obrig_cond_ref_sku(uuid)', 'EXECUTE') OR has_function_privilege('anon', 'public._obrig_cond_ref_sku(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._obrig_cond_preco_custo(uuid)', 'EXECUTE') OR has_function_privilege('anon', 'public._obrig_cond_preco_custo(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._obrig_cond_cor(uuid,boolean)', 'EXECUTE') OR has_function_privilege('anon', 'public._obrig_cond_cor(uuid,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'obrig9996_pos: uma das 3 funcoes novas ficou chamavel pelo navegador' USING ERRCODE = 'P0001';
  END IF;
  -- a isencao da Auditoria e estreita (so vale com a 998800 viva, que libera a coluna): a chave de dinheiro de VERDADE (custo_x) segue escondida e as 4 do catalogo aparecem
  IF public._auditoria_numjson_ok('tenant_config', 'obrig_colunas') THEN
    IF (public._auditoria_dados_mascarados('tenant_config', '{"obrig_colunas":{"proprio":{"preco_custo_calculado":"aprovado","custo_x":"aprovado"}}}'::jsonb) #>> '{obrig_colunas,proprio,preco_custo_calculado}') IS DISTINCT FROM 'aprovado'
       OR (public._auditoria_dados_mascarados('tenant_config', '{"obrig_colunas":{"proprio":{"preco_custo_calculado":"aprovado","custo_x":"aprovado"}}}'::jsonb) #>> '{obrig_colunas,proprio,custo_x}') IS NOT DISTINCT FROM 'aprovado'
       OR (public._auditoria_dados_mascarados('modelos', '{"obrig_colunas":{"proprio":{"preco_custo_calculado":"aprovado"}}}'::jsonb) #>> '{obrig_colunas,proprio,preco_custo_calculado}') IS NOT DISTINCT FROM 'aprovado' THEN
      RAISE EXCEPTION 'obrig9996_pos: a isencao das 4 chaves da Auditoria nao ficou estreita' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF cardinality(public._obrig_catalogo()) <> 43 THEN
    RAISE EXCEPTION 'obrig9996_pos: o catalogo nao ficou com 43 chaves' USING ERRCODE = 'P0001';
  END IF;
  -- o inventario das unidades: toda condicao do catalogo e preenchida por alguma unidade e nenhuma unidade aponta para fora do catalogo
  IF EXISTS (SELECT 1 FROM unnest(public._obrig_catalogo()) AS k(k)
              WHERE NOT EXISTS (SELECT 1 FROM jsonb_each(public._obrig_unidades()) AS u(key, value), jsonb_array_elements_text(u.value) AS c(c) WHERE c.c = k.k))
     OR EXISTS (SELECT 1 FROM jsonb_each(public._obrig_unidades()) AS u(key, value), jsonb_array_elements_text(u.value) AS c(c) WHERE NOT (c.c = ANY (public._obrig_catalogo()))) THEN
    RAISE EXCEPTION 'obrig9996_pos: o inventario das unidades nao cobre o catalogo (ou aponta para chave fora dele)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
