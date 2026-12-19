-- Lacrado: a grade PEDIDA da OC do produto COMPRADO (Acabado e Importado) fica travada no banco quando o card do produto esta lacrado (Task 2B do plano
-- docs/superpowers/plans/2026-12-18-lacrado-fechar-trava-grade.md; decisao do dono de 18/dez, 13h55: "se estiver lacrado, isso nao deve ser editavel"; D4, D6,
-- D11, D12, D13, D14, D15). Para mudar o pedido, e preciso reabrir o lacrado. Continuam livres: recebida, defeito, recebimento, valores, status e a grade real.
-- Acrescimo de 19/dez (achado do teste de navegador do 64o): o produto comprado com card LACRADO tambem NAO se exclui (nem sem OC, nem pelo super admin): item (D) abaixo.
-- NENHUMA funcao existente e redefinida (nem _salvar_oc_*_itens_core, _receber_item_oc_*_core, _fazer_pedido_*_core, _vincular_oc_*_core, _excluir_oc_*_core,
-- _excluir_produto_*_core, _salvar_produto_*_core, _limpar_produto_*_core): so gatilhos novos, na mesma linha da 480000 (so auth.uid(), funcoes DEFINER, auxiliares sem EXECUTE).
-- ============================== O QUE FICA TRAVADO (D12, D13, D14) ==============================
--   (A) ITEM DA OC (ocs_p_acabado_itens e ocs_importado_itens): fn_lacrado_oc_item('pa'|'pi') + trg_aab_lacrado_pedido, BEFORE INSERT OR UPDATE OR DELETE por linha.
--       Compara so as PECAS PEDIDAS (_lacrado_pedida_canon de grade_detalhe + qtd_total); recebida, defeito, status, datas, NF, responsavel, valores, desconto,
--       landed, peso, nome, taxonomia, proporcao e variantes do item sao neutros. Regra, por item (P = produto do item; "card lacrado" = modelos.lacrado do card do P):
--         (1) UPDATE com o MESMO produto: mesma pedida e mesmo qtd_total = passa sem ler nada (todo Salvar sem mudanca, o "ordem + 1000000" do Salvar, receber, landed);
--             mudou a pedida ou o qtd_total e o card esta lacrado = 42501 'lacrado_pedido_travado'. Produto nulo (item avulso) ou sem card passa.
--         (2) SAIDA do produto (DELETE, a cascata da exclusao da OC, ou UPDATE que troca/zera o produto): item sem peca nenhuma e qtd_total 0 sai sem recusa; senao,
--             card lacrado = 'lacrado_pedido_travado' (tirar da OC, excluir a OC e desvincular sao mudar o pedido; o Salvar inteiro cai).
--         (3) ENTRADA do produto (INSERT, ou UPDATE que poe/troca o produto): card lacrado e pedida DIFERENTE da grade do card = P0001 'lacrado_pedido_difere'.
--             "Fazer pedido", "Adicionar produto" e vincular entram quando o pedido nasce IGUAL a grade lacrada (_lacrado_card_grade_canon) E o qtd_total do item
--             e a soma dessa pedida (o Salvar da OC so confere soma = total quando o total e > 0: um item avulso com total 0 e a grade cheia entraria sem esta
--             conferencia; em "Fazer pedido" o servidor ja monta qtd_total = soma da grade). Item avulso com produto digitado cai na mesma regra. Produto sem card passa.
--       DETAIL = nome de quem lacrou (vazio no lacrado antigo); HINT = nome do produto. Nome de pessoa e de produto nunca vao na mensagem.
--   (B) PRODUTO (produtos_acabados e produtos_importados): fn_lacrado_produto + trg_aab_lacrado_produto, BEFORE UPDATE por linha. Card lacrado = 42501
--       'lacrado_grade_travada' (DETAIL = quem lacrou) se mudar qtd_total, o canon de grade_proporcao ({tamanho: peso}, so peso > 0) ou se SOLTAR/TROCAR o modelo_id
--       (e a unica coluna do vinculo que o cliente grava direto; sem isso bastaria desligar o produto do card). Ligar nulo -> card passa; card apagado (a FK zera o
--       modelo_id) passa; valor_unitario e desconto_pct sao neutros. Se o numero mudou junto com o vinculo, olha tambem o card de destino.
--   (C) QUANTIDADE POR COR (produto_acabado_variantes e produto_importado_variantes): o Salvar do produto APAGA e REINSERE todas as variantes a cada gravacao, inclusive
--       sem mudanca; um gatilho por linha imediato recusaria o Salvar do nome. Saida SEM redefinir funcao nenhuma: RETRATO na transacao + CONFERENCIA no COMMIT.
--       fn_lacrado_variantes_antes (trg_aab_lacrado_var_antes, BEFORE I/U/D por linha): no 1o toque do produto na transacao guarda na GUC local app.lacrado_var_antes
--       (jsonb, set_config local) a chave '<pa|pi>:<produto>' com o canon das variantes {"<ordem>": qtd} (so qtd > 0, soma por ordem), ou jsonb null se o card nao esta
--       lacrado. fn_lacrado_variantes_depois (CONSTRAINT TRIGGER trg_zy_lacrado_var_depois, AFTER I/U/D por linha, DEFERRABLE INITIALLY DEFERRED, mesmo molde do
--       trg_zz_integracao_trava_var): no COMMIT, retrato nao nulo e canon de agora diferente = 42501 'lacrado_grade_travada' (a transacao inteira cai). Depois de conferir,
--       SEMPRE apaga a chave daquele produto (o retrato vale por conferencia; nao fica preso de uma chamada para a outra). Cor e peso da variante sao neutros (D11a).
--   (D) EXCLUSAO DO PRODUTO (produtos_acabados e produtos_importados): fn_lacrado_produto_excluir + trg_aab_lacrado_produto_excluir, BEFORE DELETE por linha (tgtype 11), SECURITY DEFINER,
--       no molde da fn_lacrado_card_excluir da 480000. Com JWT (auth.uid() presente) e o card ligado ao produto (modelo_id) LACRADO = 42501 'lacrado_card_excluir' (o mesmo codigo e o mesmo texto da
--       tela de excluir o card: "Este produto esta fechado (Lacrado)... Reabra o lacrado para excluir"), DETAIL = nome de quem lacrou (vazio no lacrado antigo), HINT = nome do produto. Vale tambem
--       para o super admin (D15) e para produto SEM OC (com OC o _excluir_produto_*_core ja recusa antes: "Desvincule a OC"). Produto sem card (modelo_id nulo) e card aberto passam; reaberto volta a
--       excluir. O card e lido pela _lacrado_card da 480000 (FOR KEY SHARE, D6): o Fechar que chega depois espera este DELETE; o DELETE que chega depois do Fechar ve o lacre. Card de OUTRA loja
--       para quem nao e super admin recusa com DETAIL e HINT vazios (falha fechado). Sem JWT passa: migration, psql, service_role, cron; o wipe da loja (reset_loja/excluir_loja) roda em
--       session_replication_role = replica e nem dispara gatilho de usuario. Nome do gatilho (trg_aab_...) fica ANTES do trg_zz_integracao_trava: card lacrado E integravel = sai primeiro o lacre;
--       reaberto, sai 'integracao_travado: excluir'. Nenhuma funcao existente e redefinida: _excluir_produto_acabado_core/_excluir_produto_importado_core (os UNICOS que apagam produto, via DELETE
--       em produtos_*, e o cliente nao tem DELETE na tabela) seguem como estao. Outros caminhos que tirariam o produto do card lacrado ja estavam fechados: limpar_produto (recusa produto com card),
--       soltar/trocar o modelo_id (fn_lacrado_produto, item B), excluir o card (trg_aab_lacrado_card_excluir da 480000) e excluir a OC (o item da OC, item A; excluir a OC nao apaga o produto).
--   Quem fica de fora de proposito (D11): trocar so a COR de uma variante mantendo as quantidades; item avulso e produto sem card (nao ha card para olhar); pedido que ja
--   era diferente da grade do card na hora do lacre (congela como esta). Escrita sem JWT (migration, psql, service_role, cron) passa em todos os gatilhos: o criterio e
--   auth.uid(), que atravessa funcao DEFINER, e nao ha ramo current_user.
-- ============================== AUXILIARES (todas com search_path = public e EXECUTE revogado de PUBLIC, anon e authenticated) ==============================
--   _lacrado_pedida_canon(jsonb) IMMUTABLE: {"<ordem>": {"<tamanho>": n}}, so n > 0, n = greatest(round(pedida), 0); numero JSON ou texto numerico valem, o resto = 0;
--       variante sem celula > 0 some. Nao e o _pa_grade_pedida_only (mantem celula 0: uma celula vazia criada pela tela viraria "mudanca").
--   _lacrado_prop_canon(jsonb) IMMUTABLE: {"<tamanho>": peso}, so peso > 0 (mesma leitura de numero).
--   _lacrado_card_grade_canon(uuid) STABLE DEFINER: {"<variante_numero>": {"<tamanho>": n}} do modelo_grades, via _lacrado_grade_canon (470000)->'g'; linha sem peca SOME (os dois
--       canons coincidem no vazio). Em card de comprado variante_numero = ordem da variante do produto (a mesma chave da pedida). O total da linha nao entra.
--   _lacrado_card_do_produto(familia, produto) VOLATILE DEFINER, RETURNS TABLE(modelo_id, lacrado, por_nome, produto_nome): le o produto e o card (FOR KEY SHARE no card, D6: a mesma
--       trava que a FK ja pega; nao conflita com o UPDATE do rev, conflita com o FOR UPDATE do fechar_lacrado, entao quem chega depois enxerga o estado do outro; a pedida nao
--       sobe o rev do card, entao o fechar nao leva P0409). Nenhuma linha = produto ausente; modelo_id nulo = sem card. Card de OUTRA loja devolve lacrado = true SEM nomes
--       (falha fechado, como a _lacrado_card da 480000): o gatilho recusa com DETAIL e HINT vazios.
-- ============================== FATO MEDIDO NA COPIA (18/dez) ==============================
-- authenticated e anon NAO tem INSERT/UPDATE/DELETE nas 6 tabelas (itens e cabecalhos da OC de PA e PI, variantes de PA e PI); em produtos_acabados/produtos_importados o
-- UPDATE do cliente e so nas colunas mix_id e modelo_id e o DELETE nao existe. A escrita direta cai em 42501 'permission denied for table' ANTES de qualquer gatilho (D15). Esta migration RECUSA
-- (P0001) se esse privilegio reabrir; tests/integration/lacrado-pedido.test.ts tem o mesmo anti-drift e manda rever a D12 e a D15.
-- TRAVAS MEDIDAS por pg_locks na copia (txn revertida; tests/integration/lacrado-excluir-comprado.test.ts mede de novo os 2 gatilhos do item D): o CREATE TRIGGER desta migration toma SHARE ROW EXCLUSIVE SO nas 6 tabelas (ocs_p_acabado_itens, ocs_importado_itens,
-- produtos_acabados, produtos_importados, produto_acabado_variantes, produto_importado_variantes) e em NENHUMA tabela de auth, storage ou realtime (diferente do DROP TRIGGER em
-- modelos do P-137). Ja o DROP TRIGGER do _down_drop toma ACCESS EXCLUSIVE nas 6 E em 23 tabelas de auth (16), storage (5) e realtime (2) ate o COMMIT: so o _down_drop, em horario
-- calmo; o FREIO (_down) nao pega trava de tabela e basta para liberar a pedida.
-- ============================== TRAVA / HORARIO ==============================
-- CREATE TRIGGER pega SHARE ROW EXCLUSIVE em cada uma das 6 tabelas ate o COMMIT (bloqueia ESCRITA nelas, nao as leituras): HORARIO CALMO. Os 2 gatilhos de exclusao (item D) ficam em produtos_acabados e
-- produtos_importados, que ja estao entre as 6: nenhuma tabela nova. Reaplicada sobre um banco que ja tem a 510000 sem o item D, esta migration so cria esses 2 gatilhos (trava so nessas 2 tabelas). lock_timeout 1500ms + ate 3
-- tentativas por gatilho dentro do proprio arquivo (1s entre elas), em 55P03 (lock_not_available) e em 40P01 (deadlock_detected): esgotadas as 3, o erro sobe e NADA muda (um unico
-- BEGIN...COMMIT), e so rodar de novo. Ordem dos gatilhos = a ordem em que os gravadores tocam as tabelas (item da OC, depois produto [UPDATE e, depois, DELETE], depois variantes), medida nas RPCs vivas. Reaplicar com tudo no lugar NAO toma
-- trava nenhuma (cada passo so age se falta). Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ORDEM ==============================
-- Aplicacao: 20261231469000 -> 470000 -> 480000 -> 500000 -> 510000 (esta). Volta LIFO: 510000_down (FREIO) -> 500000_down -> 480000_down -> 470000_down -> 469000_down. O
-- _down_drop desta (e o FREIO) tem de rodar ANTES do _down_drop da 470000, que apaga a _lacrado_grade_canon que a _lacrado_card_grade_canon usa (o da 470000 recusa enquanto
-- houver funcao que cite a grade canonica). Os arquivos das outras migrations NAO sao editados: o _down da 470000 ja recusa enquanto um gatilho trg_aab_lacrado_* citar
-- 'lacrado_grade_travada' (fn_lacrado_produto cita), mas NAO enxerga fn_lacrado_oc_item: so a ordem LIFO protege a pedida da OC; sem o FREIO desta antes, a trava do pedido
-- seguiria viva sem as RPCs de reabrir.
-- Guarda: a 470000 (fechar_lacrado e a _lacrado_grade_canon no texto dela) e a 480000 (_lacrado_card e fn_lacrado_grade) tem de estar VIVAS; as 6 tabelas sem escrita do
-- cliente; cada funcao desta migration tem de estar AUSENTE, no texto DEPOIS ou, a de gatilho, no texto NEUTRO que o _down deixa (ida -> volta -> ida). Texto estranho = P0001
-- 'lacrado510_dep: ...' e NADA muda. Gatilho existente e divergente (desabilitado, outra funcao/evento/argumento) = P0001; sem DROP TRIGGER na ida.
-- Volta: supabase/rollback/20261231510000_lacrado_trava_pedido_oc_down.sql (FREIO: as 5 funcoes de gatilho viram passa-direto, sem trava de tabela) e
-- ..._down_drop.sql (opcional, DEPOIS, horario calmo: DROP dos 10 gatilhos e das 9 funcoes).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

-- Passo 0: dependencias e guarda de texto (nada muda se algo estiver fora do esperado).
DO $guarda$
DECLARE
  r record;
  v text;
  v_tab text;
BEGIN
  IF to_regprocedure('public.fechar_lacrado(uuid,integer)') IS NULL OR to_regprocedure('public._lacrado_grade_canon(jsonb,integer)') IS NULL THEN
    RAISE EXCEPTION 'lacrado510_dep: aplique a 20261231470000_lacrado_colunas_rpcs antes (fechar_lacrado/_lacrado_grade_canon ausentes)' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public._lacrado_grade_canon(jsonb,integer)'))) <> '6ad90cef6e158cd27496ed42264379b8' THEN
    RAISE EXCEPTION 'lacrado510_dep: _lacrado_grade_canon fora do texto da 470000' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._lacrado_card(uuid)') IS NULL OR to_regprocedure('public.fn_lacrado_grade()') IS NULL THEN
    RAISE EXCEPTION 'lacrado510_dep: aplique a 20261231480000_lacrado_trava_grade antes (_lacrado_card/fn_lacrado_grade ausentes)' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public._lacrado_card(uuid)'))) <> '144eb8d19aa4e433ce4e4f77921f7bac' THEN
    RAISE EXCEPTION 'lacrado510_dep: _lacrado_card fora do texto da 480000' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.fn_lacrado_grade()')));
  IF v NOT IN ('0ea8289d89327ca7be6f3959f9af042e', 'd92246640663c58c4aaf35056a02b5c3') THEN
    RAISE EXCEPTION 'lacrado510_dep: fn_lacrado_grade fora do texto da 480000 (md5 %)', v USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos'
        AND column_name IN ('lacrado', 'lacrado_em', 'lacrado_por_nome')) <> 3
     OR to_regclass('public.modelo_grades') IS NULL THEN
    RAISE EXCEPTION 'lacrado510_dep: modelos.lacrado/lacrado_em/lacrado_por_nome ou modelo_grades ausentes' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.get_user_tenant_id()') IS NULL THEN
    RAISE EXCEPTION 'lacrado510_dep: get_user_tenant_id ausente' USING ERRCODE = 'P0001';
  END IF;
  -- as 6 tabelas existem e o cliente nao grava nelas (D15): se a porta abrir, a trava precisa ser revista antes
  FOREACH v_tab IN ARRAY ARRAY['ocs_p_acabado_itens', 'ocs_importado_itens', 'ocs_p_acabado', 'ocs_importado', 'produto_acabado_variantes', 'produto_importado_variantes',
                               'produtos_acabados', 'produtos_importados'] LOOP
    IF to_regclass('public.' || v_tab) IS NULL THEN
      RAISE EXCEPTION 'lacrado510_dep: tabela % ausente', v_tab USING ERRCODE = 'P0001';
    END IF;
    FOR r IN SELECT p.papel, pv.priv FROM (VALUES ('authenticated'), ('anon')) AS p(papel) CROSS JOIN (VALUES ('INSERT'), ('UPDATE'), ('DELETE')) AS pv(priv) LOOP
      IF has_table_privilege(r.papel, 'public.' || v_tab, r.priv) THEN
        RAISE EXCEPTION 'lacrado510_dep: % tem % em % (a porta direta reabriu; reveja a D12/D15 antes)', r.papel, r.priv, v_tab USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._lacrado_pedida_canon(jsonb)',      '5220f525fe2eda04da7eb7369b0efb12',   NULL::text),
      ('public._lacrado_prop_canon(jsonb)',        'c012936393439464c2cf3ed70f0bf70b',     NULL::text),
      ('public._lacrado_card_grade_canon(uuid)',   'e51e12c49178453199b9e30cd022c8de',     NULL::text),
      ('public._lacrado_card_do_produto(text,uuid)', 'b06c5f4e7b8ad2e9d99687cb9aa4005e',    NULL::text),
      ('public.fn_lacrado_oc_item()',              'bbaadc0f2adb9300420e0699b2ff61a8',        'd2b904e0ea639afa508c5ee856f02036'),
      ('public.fn_lacrado_produto()',              'c10da222e1ac1b2ece6c3a526f289693',        'b2c6044a44f24773d2db8fdead9ed75c'),
      ('public.fn_lacrado_variantes_antes()',      '584d672e1d202e2c92197141134462ac',      '3628fbece10613bf3ed90e9590215750'),
      ('public.fn_lacrado_variantes_depois()',     '63aa0e08289361fae00d5b12ef9e391a',     '1a936a4bad501c4b54eaf4ab2ab3ebff'),
      ('public.fn_lacrado_produto_excluir()',      'cf18e6300f554cd8ddb96b5547bb23bc',      'd84f182ef564bdbb62c16d59d1df5249')
    ) AS x(sig, depois, neutro) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v <> r.depois AND v IS DISTINCT FROM r.neutro THEN
        RAISE EXCEPTION 'lacrado510_dep: % com texto desconhecido (md5 %)', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- (1) a pedida canonica de um grade_detalhe do item da OC.
CREATE OR REPLACE FUNCTION public._lacrado_pedida_canon(_grade_detalhe jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(jsonb_object_agg(v.k, v.t), '{}'::jsonb)
    FROM (
      SELECT va.key AS k, jsonb_object_agg(x.tk, x.n) AS t
        FROM jsonb_each(CASE WHEN jsonb_typeof(_grade_detalhe) = 'object' THEN _grade_detalhe ELSE '{}'::jsonb END) AS va
       CROSS JOIN LATERAL (
              SELECT ce.key AS tk,
                     CASE jsonb_typeof(ce.value -> 'pedida')
                       WHEN 'number' THEN greatest(round((ce.value ->> 'pedida')::numeric), 0)
                       WHEN 'string' THEN (CASE WHEN btrim(ce.value ->> 'pedida', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$'
                                                THEN greatest(round(btrim(ce.value ->> 'pedida', E' \t\r\n')::numeric), 0) ELSE 0 END)
                       ELSE 0
                     END AS n
                FROM jsonb_each(CASE WHEN jsonb_typeof(va.value) = 'object' THEN va.value ELSE '{}'::jsonb END) AS ce
               WHERE jsonb_typeof(ce.value) = 'object'
            ) x
       WHERE x.n > 0
       GROUP BY va.key
    ) v;
$function$;

-- (2) a proporcao canonica do produto: {"<tamanho>": peso}, so peso > 0.
CREATE OR REPLACE FUNCTION public._lacrado_prop_canon(_grade_proporcao jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT coalesce((
    SELECT jsonb_object_agg(x.k, x.n)
      FROM (
        SELECT ce.key AS k,
               CASE jsonb_typeof(ce.value)
                 WHEN 'number' THEN (ce.value #>> '{}')::numeric
                 WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$'
                                          THEN btrim(ce.value #>> '{}', E' \t\r\n')::numeric ELSE 0 END)
                 ELSE 0
               END AS n
          FROM jsonb_each(CASE WHEN jsonb_typeof(_grade_proporcao) = 'object' THEN _grade_proporcao ELSE '{}'::jsonb END) AS ce
      ) x
     WHERE x.n > 0), '{}'::jsonb);
$function$;

-- (3) a grade do card por variante (so tamanhos com peca; linha sem peca some). Quem chama e funcao DEFINER que ja conferiu a loja do card.
CREATE OR REPLACE FUNCTION public._lacrado_card_grade_canon(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(jsonb_object_agg(z.vn, z.g), '{}'::jsonb)
    FROM (
      SELECT mg.variante_numero::text AS vn, (public._lacrado_grade_canon(mg.grades, mg.grade_total) -> 'g') AS g
        FROM public.modelo_grades mg
       WHERE mg.modelo_id = _modelo_id
    ) z
   WHERE z.g <> '{}'::jsonb;
$function$;

-- (4) o card do produto (DEFINER, VOLATILE: pega FOR KEY SHARE no card, D6). O nome do lacrador e do produto so saem para card da MESMA loja de quem chama.
CREATE OR REPLACE FUNCTION public._lacrado_card_do_produto(_familia text, _produto_id uuid)
 RETURNS TABLE(modelo_id uuid, lacrado boolean, por_nome text, produto_nome text)
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_modelo uuid;
  v_nome text;
  v_card_tenant uuid;
  v_lac boolean;
  v_por text;
BEGIN
  IF _produto_id IS NULL THEN
    RETURN;
  END IF;
  IF _familia = 'pa' THEN
    SELECT p.modelo_id, p.nome INTO v_modelo, v_nome FROM public.produtos_acabados p WHERE p.id = _produto_id;
  ELSE
    SELECT p.modelo_id, p.nome INTO v_modelo, v_nome FROM public.produtos_importados p WHERE p.id = _produto_id;
  END IF;
  IF NOT FOUND THEN
    RETURN;  -- produto ausente (apagado na mesma transacao): nada a olhar
  END IF;
  IF v_modelo IS NULL THEN
    RETURN QUERY SELECT NULL::uuid, false, NULL::text, v_nome;  -- sem card
    RETURN;
  END IF;
  -- 1o a loja do card, SEM trava de linha (id alheio nao toma trava nem diz nada alem de "e lacrado e nao e seu": falha fechado)
  SELECT m.tenant_id INTO v_card_tenant FROM public.modelos m WHERE m.id = v_modelo;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, false, NULL::text, v_nome;  -- card ausente (cascata): sem card
    RETURN;
  END IF;
  IF v_card_tenant IS DISTINCT FROM public.get_user_tenant_id() THEN
    RETURN QUERY SELECT v_modelo, true, NULL::text, NULL::text;
    RETURN;
  END IF;
  -- D6: FOR KEY SHARE (conflita com o FOR UPDATE do fechar_lacrado; quem chega depois enxerga o estado do outro)
  SELECT m.lacrado, m.lacrado_por_nome INTO v_lac, v_por FROM public.modelos m WHERE m.id = v_modelo AND m.tenant_id = v_card_tenant FOR KEY SHARE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, false, NULL::text, v_nome;
    RETURN;
  END IF;
  RETURN QUERY SELECT v_modelo, coalesce(v_lac, false), v_por, coalesce(v_nome, '');
END;
$function$;

-- (5) o gatilho dos itens da OC (DEFINER; criterio auth.uid(); argumento 'pa' ou 'pi').
CREATE OR REPLACE FUNCTION public.fn_lacrado_oc_item()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_fam text := TG_ARGV[0];
  v_old uuid;
  v_new uuid;
  c record;
BEGIN
  -- sem JWT (migration, psql, service_role, cron): passa. O criterio e auth.uid(), que atravessa funcao DEFINER.
  IF auth.uid() IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    IF v_fam = 'pa' THEN v_old := OLD.produto_acabado_id; ELSE v_old := OLD.produto_importado_id; END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF v_fam = 'pa' THEN v_new := NEW.produto_acabado_id; ELSE v_new := NEW.produto_importado_id; END IF;
  END IF;
  -- caso comum (Salvar sem mudanca, ordem + 1000000, receber, landed): produto, pedida e total iguais = passa sem ler nada
  IF TG_OP = 'UPDATE' THEN
    IF v_old IS NOT DISTINCT FROM v_new AND NEW.grade_detalhe IS NOT DISTINCT FROM OLD.grade_detalhe AND NEW.qtd_total IS NOT DISTINCT FROM OLD.qtd_total THEN
      RETURN NEW;
    END IF;
  END IF;
  -- (1) UPDATE com o mesmo produto
  IF TG_OP = 'UPDATE' AND v_old IS NOT DISTINCT FROM v_new THEN
    IF v_new IS NULL THEN
      RETURN NEW;  -- item avulso
    END IF;
    IF coalesce(NEW.qtd_total, 0) = coalesce(OLD.qtd_total, 0)
       AND public._lacrado_pedida_canon(NEW.grade_detalhe) = public._lacrado_pedida_canon(OLD.grade_detalhe) THEN
      RETURN NEW;  -- as mesmas pecas (so recebida, defeito ou o formato da celula): neutro
    END IF;
    SELECT k.* INTO c FROM public._lacrado_card_do_produto(v_fam, v_new) AS k;
    IF FOUND AND c.modelo_id IS NOT NULL AND c.lacrado THEN
      RAISE EXCEPTION 'lacrado_pedido_travado' USING ERRCODE = '42501', DETAIL = coalesce(c.por_nome, ''), HINT = coalesce(c.produto_nome, '');
    END IF;
    RETURN NEW;
  END IF;
  -- (2) SAIDA do produto (DELETE, ou UPDATE que troca/zera o produto)
  IF TG_OP IN ('DELETE', 'UPDATE') AND v_old IS NOT NULL AND v_old IS DISTINCT FROM v_new THEN
    IF NOT (coalesce(OLD.qtd_total, 0) = 0 AND public._lacrado_pedida_canon(OLD.grade_detalhe) = '{}'::jsonb) THEN
      SELECT k.* INTO c FROM public._lacrado_card_do_produto(v_fam, v_old) AS k;
      IF FOUND AND c.modelo_id IS NOT NULL AND c.lacrado THEN
        RAISE EXCEPTION 'lacrado_pedido_travado' USING ERRCODE = '42501', DETAIL = coalesce(c.por_nome, ''), HINT = coalesce(c.produto_nome, '');
      END IF;
    END IF;
  END IF;
  -- (3) ENTRADA do produto (INSERT, ou UPDATE que poe/troca o produto): o pedido tem de nascer IGUAL a grade lacrada
  IF TG_OP IN ('INSERT', 'UPDATE') AND v_new IS NOT NULL AND v_new IS DISTINCT FROM v_old THEN
    SELECT k.* INTO c FROM public._lacrado_card_do_produto(v_fam, v_new) AS k;
    IF FOUND AND c.modelo_id IS NOT NULL AND c.lacrado THEN
      IF c.produto_nome IS NULL OR public._lacrado_pedida_canon(NEW.grade_detalhe) IS DISTINCT FROM public._lacrado_card_grade_canon(c.modelo_id)
         OR coalesce(NEW.qtd_total, 0) <> (SELECT coalesce(sum((t.value)::numeric), 0)
                                             FROM jsonb_each(public._lacrado_pedida_canon(NEW.grade_detalhe)) v, jsonb_each(v.value) t) THEN
        RAISE EXCEPTION 'lacrado_pedido_difere' USING ERRCODE = 'P0001', DETAIL = coalesce(c.por_nome, ''), HINT = coalesce(c.produto_nome, '');
      END IF;
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$function$;

-- (6) o gatilho do produto: qtd_total, proporcao e o vinculo com o card (DEFINER; criterio auth.uid()).
CREATE OR REPLACE FUNCTION public.fn_lacrado_produto()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_num boolean := false;
  v_solta boolean;
  v_estado text;
  v_nome text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.qtd_total IS NOT DISTINCT FROM OLD.qtd_total AND NEW.grade_proporcao IS NOT DISTINCT FROM OLD.grade_proporcao
     AND NEW.modelo_id IS NOT DISTINCT FROM OLD.modelo_id THEN
    RETURN NEW;  -- nenhum numero nem vinculo mudou (nome, preco, categoria, mix...): neutro
  END IF;
  IF coalesce(NEW.qtd_total, 0) <> coalesce(OLD.qtd_total, 0) THEN
    v_num := true;
  ELSIF NEW.grade_proporcao IS DISTINCT FROM OLD.grade_proporcao THEN
    v_num := public._lacrado_prop_canon(NEW.grade_proporcao) <> public._lacrado_prop_canon(OLD.grade_proporcao);
  END IF;
  v_solta := OLD.modelo_id IS NOT NULL AND NEW.modelo_id IS DISTINCT FROM OLD.modelo_id;
  IF NOT v_num AND NOT v_solta THEN
    RETURN NEW;  -- so formato da proporcao, ou nulo -> card
  END IF;
  -- o card de ONDE o produto esta saindo/ficando (soltar, trocar ou mudar numero de produto lacrado)
  IF OLD.modelo_id IS NOT NULL THEN
    SELECT k.estado, k.por_nome INTO v_estado, v_nome FROM public._lacrado_card(OLD.modelo_id) AS k;
    IF v_estado = 'lacrado' THEN
      RAISE EXCEPTION 'lacrado_grade_travada' USING ERRCODE = '42501', DETAIL = coalesce(v_nome, '');
    ELSIF v_estado = 'outra_loja' THEN
      RAISE EXCEPTION 'lacrado_grade_travada' USING ERRCODE = '42501', DETAIL = '';
    END IF;
  END IF;
  -- numero mudou JUNTO com a troca/ligacao do card: o card de destino tambem nao pode estar lacrado
  IF v_num AND NEW.modelo_id IS NOT NULL AND NEW.modelo_id IS DISTINCT FROM OLD.modelo_id THEN
    SELECT k.estado, k.por_nome INTO v_estado, v_nome FROM public._lacrado_card(NEW.modelo_id) AS k;
    IF v_estado = 'lacrado' THEN
      RAISE EXCEPTION 'lacrado_grade_travada' USING ERRCODE = '42501', DETAIL = coalesce(v_nome, '');
    ELSIF v_estado = 'outra_loja' THEN
      RAISE EXCEPTION 'lacrado_grade_travada' USING ERRCODE = '42501', DETAIL = '';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

-- (7) variantes, ANTES: o retrato do produto no 1o toque da transacao (GUC local app.lacrado_var_antes).
CREATE OR REPLACE FUNCTION public.fn_lacrado_variantes_antes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_fam text;
  v_ids uuid[] := ARRAY[]::uuid[];
  v_id uuid;
  v_chave text;
  v_mapa jsonb;
  v_snap jsonb;
  v_mudou boolean := false;
  c record;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_TABLE_NAME = 'produto_acabado_variantes' THEN
    v_fam := 'pa';
    IF TG_OP <> 'INSERT' THEN v_ids := array_append(v_ids, OLD.produto_acabado_id); END IF;
    IF TG_OP <> 'DELETE' THEN v_ids := array_append(v_ids, NEW.produto_acabado_id); END IF;
  ELSE
    v_fam := 'pi';
    IF TG_OP <> 'INSERT' THEN v_ids := array_append(v_ids, OLD.produto_importado_id); END IF;
    IF TG_OP <> 'DELETE' THEN v_ids := array_append(v_ids, NEW.produto_importado_id); END IF;
  END IF;
  v_mapa := coalesce(nullif(current_setting('app.lacrado_var_antes', true), '')::jsonb, '{}'::jsonb);
  FOR v_id IN SELECT DISTINCT x FROM unnest(v_ids) AS x WHERE x IS NOT NULL LOOP
    v_chave := v_fam || ':' || v_id::text;
    IF v_mapa ? v_chave THEN
      CONTINUE;  -- o retrato deste produto ja foi tirado nesta transacao
    END IF;
    SELECT k.* INTO c FROM public._lacrado_card_do_produto(v_fam, v_id) AS k;
    IF FOUND AND c.modelo_id IS NOT NULL AND c.lacrado THEN
      IF v_fam = 'pa' THEN
        SELECT coalesce(jsonb_object_agg(q.o, q.n), '{}'::jsonb) INTO v_snap
          FROM (SELECT v.ordem::text AS o, sum(greatest(v.qtd, 0)) AS n FROM public.produto_acabado_variantes v
                 WHERE v.produto_acabado_id = v_id GROUP BY v.ordem HAVING sum(greatest(v.qtd, 0)) > 0) q;
      ELSE
        SELECT coalesce(jsonb_object_agg(q.o, q.n), '{}'::jsonb) INTO v_snap
          FROM (SELECT v.ordem::text AS o, sum(greatest(v.qtd, 0)) AS n FROM public.produto_importado_variantes v
                 WHERE v.produto_importado_id = v_id GROUP BY v.ordem HAVING sum(greatest(v.qtd, 0)) > 0) q;
      END IF;
    ELSE
      v_snap := 'null'::jsonb;  -- card aberto, sem card ou produto ausente: nada a conferir no commit
    END IF;
    v_mapa := v_mapa || jsonb_build_object(v_chave, v_snap);
    v_mudou := true;
  END LOOP;
  IF v_mudou THEN
    PERFORM set_config('app.lacrado_var_antes', v_mapa::text, true);
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$function$;

-- (8) variantes, DEPOIS: a conferencia no COMMIT (CONSTRAINT TRIGGER adiado).
CREATE OR REPLACE FUNCTION public.fn_lacrado_variantes_depois()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_fam text;
  v_ids uuid[] := ARRAY[]::uuid[];
  v_id uuid;
  v_chave text;
  v_mapa jsonb;
  v_ret jsonb;
  v_atual jsonb;
  c record;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;
  IF TG_TABLE_NAME = 'produto_acabado_variantes' THEN
    v_fam := 'pa';
    IF TG_OP <> 'INSERT' THEN v_ids := array_append(v_ids, OLD.produto_acabado_id); END IF;
    IF TG_OP <> 'DELETE' THEN v_ids := array_append(v_ids, NEW.produto_acabado_id); END IF;
  ELSE
    v_fam := 'pi';
    IF TG_OP <> 'INSERT' THEN v_ids := array_append(v_ids, OLD.produto_importado_id); END IF;
    IF TG_OP <> 'DELETE' THEN v_ids := array_append(v_ids, NEW.produto_importado_id); END IF;
  END IF;
  v_mapa := coalesce(nullif(current_setting('app.lacrado_var_antes', true), '')::jsonb, '{}'::jsonb);
  FOR v_id IN SELECT DISTINCT x FROM unnest(v_ids) AS x WHERE x IS NOT NULL LOOP
    v_chave := v_fam || ':' || v_id::text;
    IF NOT (v_mapa ? v_chave) THEN
      CONTINUE;  -- ja conferido por outra linha do mesmo produto, ou sem retrato
    END IF;
    v_ret := v_mapa -> v_chave;
    -- depois de conferir (ou de ver que nao ha o que conferir), a chave SAI: o retrato vale por conferencia
    v_mapa := v_mapa - v_chave;
    PERFORM set_config('app.lacrado_var_antes', v_mapa::text, true);
    IF jsonb_typeof(v_ret) = 'null' THEN
      CONTINUE;
    END IF;
    IF v_fam = 'pa' THEN
      IF NOT EXISTS (SELECT 1 FROM public.produtos_acabados p WHERE p.id = v_id) THEN
        CONTINUE;  -- produto apagado
      END IF;
      SELECT coalesce(jsonb_object_agg(q.o, q.n), '{}'::jsonb) INTO v_atual
        FROM (SELECT v.ordem::text AS o, sum(greatest(v.qtd, 0)) AS n FROM public.produto_acabado_variantes v
               WHERE v.produto_acabado_id = v_id GROUP BY v.ordem HAVING sum(greatest(v.qtd, 0)) > 0) q;
    ELSE
      IF NOT EXISTS (SELECT 1 FROM public.produtos_importados p WHERE p.id = v_id) THEN
        CONTINUE;
      END IF;
      SELECT coalesce(jsonb_object_agg(q.o, q.n), '{}'::jsonb) INTO v_atual
        FROM (SELECT v.ordem::text AS o, sum(greatest(v.qtd, 0)) AS n FROM public.produto_importado_variantes v
               WHERE v.produto_importado_id = v_id GROUP BY v.ordem HAVING sum(greatest(v.qtd, 0)) > 0) q;
    END IF;
    IF v_atual IS DISTINCT FROM v_ret THEN
      SELECT k.* INTO c FROM public._lacrado_card_do_produto(v_fam, v_id) AS k;
      RAISE EXCEPTION 'lacrado_grade_travada' USING ERRCODE = '42501', DETAIL = coalesce(c.por_nome, '');
    END IF;
  END LOOP;
  RETURN NULL;
END;
$function$;

-- (9) o gatilho da EXCLUSAO do produto comprado: produto cujo card esta lacrado nao se exclui (DEFINER; criterio auth.uid()). Molde: fn_lacrado_card_excluir da 480000.
CREATE OR REPLACE FUNCTION public.fn_lacrado_produto_excluir()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_estado text;
  v_nome text;
BEGIN
  -- sem JWT (migration, psql, service_role, cron): passa. O wipe da loja roda em replica e nem dispara gatilho. O criterio e auth.uid(), que atravessa funcao DEFINER.
  -- Produto sem card nao tem lacre para olhar: passa.
  IF auth.uid() IS NULL OR OLD.modelo_id IS NULL THEN
    RETURN OLD;
  END IF;
  -- O card do produto, lido com a trava de linha FOR KEY SHARE (quem chega depois de um Fechar enxerga o lacre; o Fechar que chega depois espera este DELETE).
  -- Nome de quem lacrou e do produto so saem para quem e da mesma loja do card ou super admin; card de OUTRA loja recusa com DETAIL e HINT vazios (falha fechado).
  SELECT k.estado, k.por_nome INTO v_estado, v_nome FROM public._lacrado_card(OLD.modelo_id) AS k;
  IF v_estado = 'lacrado' THEN
    RAISE EXCEPTION 'lacrado_card_excluir' USING ERRCODE = '42501', DETAIL = coalesce(v_nome, ''), HINT = coalesce(OLD.nome, '');
  ELSIF v_estado = 'outra_loja' THEN
    RAISE EXCEPTION 'lacrado_card_excluir' USING ERRCODE = '42501', DETAIL = '', HINT = '';
  END IF;
  RETURN OLD;
END;
$function$;

-- grants (invariante 9: revogar dos TRES): as 4 auxiliares e as 5 funcoes de gatilho; a grade canonica do card ja nasceu revogada na 470000 e fica assim
REVOKE EXECUTE ON FUNCTION public._lacrado_pedida_canon(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._lacrado_prop_canon(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._lacrado_card_grade_canon(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._lacrado_card_do_produto(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_lacrado_oc_item() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_lacrado_produto() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_lacrado_variantes_antes() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_lacrado_variantes_depois() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_lacrado_produto_excluir() FROM PUBLIC, anon, authenticated;

-- os 10 gatilhos: guarda DEFINITION-AWARE (tgtype 31 = ROW+BEFORE+INSERT+DELETE+UPDATE; 19 = ROW+BEFORE+UPDATE; 11 = ROW+BEFORE+DELETE; 29 = ROW+AFTER+I/D/U adiado), 3 tentativas por gatilho
-- com lock_timeout de 1500ms, sem DROP TRIGGER na ida.
DO $trg$
DECLARE
  r record;
  v_ok boolean;
  v_existe boolean;
  v_lt text := current_setting('lock_timeout', true);
  v_tent int;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      (1, 'ocs_p_acabado_itens',          'trg_aab_lacrado_pedido',     'fn_lacrado_oc_item',          31, decode('7061', 'hex'), 1,
         $q$CREATE TRIGGER trg_aab_lacrado_pedido BEFORE INSERT OR DELETE OR UPDATE ON public.ocs_p_acabado_itens FOR EACH ROW EXECUTE FUNCTION public.fn_lacrado_oc_item('pa')$q$),
      (2, 'ocs_importado_itens',          'trg_aab_lacrado_pedido',     'fn_lacrado_oc_item',          31, decode('7069', 'hex'), 1,
         $q$CREATE TRIGGER trg_aab_lacrado_pedido BEFORE INSERT OR DELETE OR UPDATE ON public.ocs_importado_itens FOR EACH ROW EXECUTE FUNCTION public.fn_lacrado_oc_item('pi')$q$),
      (3, 'produtos_acabados',            'trg_aab_lacrado_produto',    'fn_lacrado_produto',          19, NULL::bytea,          0,
         $q$CREATE TRIGGER trg_aab_lacrado_produto BEFORE UPDATE ON public.produtos_acabados FOR EACH ROW EXECUTE FUNCTION public.fn_lacrado_produto()$q$),
      (4, 'produtos_importados',          'trg_aab_lacrado_produto',    'fn_lacrado_produto',          19, NULL::bytea,          0,
         $q$CREATE TRIGGER trg_aab_lacrado_produto BEFORE UPDATE ON public.produtos_importados FOR EACH ROW EXECUTE FUNCTION public.fn_lacrado_produto()$q$),
      (5, 'produtos_acabados',            'trg_aab_lacrado_produto_excluir', 'fn_lacrado_produto_excluir', 11, NULL::bytea,     0,
         $q$CREATE TRIGGER trg_aab_lacrado_produto_excluir BEFORE DELETE ON public.produtos_acabados FOR EACH ROW EXECUTE FUNCTION public.fn_lacrado_produto_excluir()$q$),
      (6, 'produtos_importados',          'trg_aab_lacrado_produto_excluir', 'fn_lacrado_produto_excluir', 11, NULL::bytea,     0,
         $q$CREATE TRIGGER trg_aab_lacrado_produto_excluir BEFORE DELETE ON public.produtos_importados FOR EACH ROW EXECUTE FUNCTION public.fn_lacrado_produto_excluir()$q$),
      (7, 'produto_acabado_variantes',    'trg_aab_lacrado_var_antes',  'fn_lacrado_variantes_antes',  31, NULL::bytea,          0,
         $q$CREATE TRIGGER trg_aab_lacrado_var_antes BEFORE INSERT OR DELETE OR UPDATE ON public.produto_acabado_variantes FOR EACH ROW EXECUTE FUNCTION public.fn_lacrado_variantes_antes()$q$),
      (8, 'produto_importado_variantes',  'trg_aab_lacrado_var_antes',  'fn_lacrado_variantes_antes',  31, NULL::bytea,          0,
         $q$CREATE TRIGGER trg_aab_lacrado_var_antes BEFORE INSERT OR DELETE OR UPDATE ON public.produto_importado_variantes FOR EACH ROW EXECUTE FUNCTION public.fn_lacrado_variantes_antes()$q$),
      (9, 'produto_acabado_variantes',    'trg_zy_lacrado_var_depois',  'fn_lacrado_variantes_depois', 29, NULL::bytea,          0,
         $q$CREATE CONSTRAINT TRIGGER trg_zy_lacrado_var_depois AFTER INSERT OR DELETE OR UPDATE ON public.produto_acabado_variantes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fn_lacrado_variantes_depois()$q$),
      (10, 'produto_importado_variantes', 'trg_zy_lacrado_var_depois',  'fn_lacrado_variantes_depois', 29, NULL::bytea,          0,
         $q$CREATE CONSTRAINT TRIGGER trg_zy_lacrado_var_depois AFTER INSERT OR DELETE OR UPDATE ON public.produto_importado_variantes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fn_lacrado_variantes_depois()$q$)
    ) AS x(ord, tabela, nome, funcao, tipo, args, nargs, ddl) ORDER BY x.ord LOOP
    SELECT
      EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = to_regclass('public.' || r.tabela) AND g.tgname = r.nome AND NOT g.tgisinternal),
      EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = to_regclass('public.' || r.tabela) AND g.tgname = r.nome AND NOT g.tgisinternal
                AND g.tgenabled = 'O' AND g.tgfoid = to_regprocedure('public.' || r.funcao || '()') AND g.tgtype = r.tipo AND g.tgnargs = r.nargs
                AND (r.args IS NULL OR substring(g.tgargs from 1 for 2) = r.args)
                AND (g.tgdeferrable AND g.tginitdeferred) = (r.tipo = 29))
      INTO v_existe, v_ok;
    IF v_ok THEN
      CONTINUE;
    END IF;
    IF v_existe THEN
      RAISE EXCEPTION 'lacrado510_dep: % existe divergente em % (desabilitado, outra funcao/evento/argumento) - rode o _down_drop e reaplique a ida em horario calmo', r.nome, r.tabela USING ERRCODE = 'P0001';
    END IF;
    v_tent := 0;
    LOOP
      v_tent := v_tent + 1;
      BEGIN
        PERFORM set_config('lock_timeout', '1500ms', true);
        EXECUTE r.ddl;
        PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
        EXIT;
      EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
        PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
        IF v_tent >= 3 THEN
          RAISE;
        END IF;
        PERFORM pg_sleep(1);
      END;
    END LOOP;
  END LOOP;
END
$trg$;

-- Pos-condicao: md5 das 9 funcoes, ACL (nenhuma executavel por anon/PUBLIC/authenticated), DEFINER onde deve (e so onde deve), search_path, 1 assinatura por nome e os 10 gatilhos.
DO $pos$
DECLARE
  r record;
  v_oid oid;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._lacrado_pedida_canon(jsonb)',        '_lacrado_pedida_canon',        '5220f525fe2eda04da7eb7369b0efb12', false),
      ('public._lacrado_prop_canon(jsonb)',          '_lacrado_prop_canon',          'c012936393439464c2cf3ed70f0bf70b',   false),
      ('public._lacrado_card_grade_canon(uuid)',     '_lacrado_card_grade_canon',    'e51e12c49178453199b9e30cd022c8de',   true),
      ('public._lacrado_card_do_produto(text,uuid)', '_lacrado_card_do_produto',     'b06c5f4e7b8ad2e9d99687cb9aa4005e',    true),
      ('public.fn_lacrado_oc_item()',                'fn_lacrado_oc_item',           'bbaadc0f2adb9300420e0699b2ff61a8',      true),
      ('public.fn_lacrado_produto()',                'fn_lacrado_produto',           'c10da222e1ac1b2ece6c3a526f289693',      true),
      ('public.fn_lacrado_variantes_antes()',        'fn_lacrado_variantes_antes',   '584d672e1d202e2c92197141134462ac',    true),
      ('public.fn_lacrado_variantes_depois()',       'fn_lacrado_variantes_depois',  '63aa0e08289361fae00d5b12ef9e391a',   true),
      ('public.fn_lacrado_produto_excluir()',        'fn_lacrado_produto_excluir',   'cf18e6300f554cd8ddb96b5547bb23bc',    true)
    ) AS x(sig, nome, md5_depois, definer) LOOP
    v_oid := to_regprocedure(r.sig);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'lacrado510_pos: funcao % ausente', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF md5(pg_get_functiondef(v_oid)) <> r.md5_depois THEN
      RAISE EXCEPTION 'lacrado510_pos: % fora do texto desta frente', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = r.nome) <> 1 THEN
      RAISE EXCEPTION 'lacrado510_pos: % tem mais de 1 assinatura', r.nome USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid AND p.prosecdef = r.definer AND p.proconfig = ARRAY['search_path=public']) THEN
      RAISE EXCEPTION 'lacrado510_pos: % sem o SECURITY DEFINER/search_path=public esperado', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', v_oid, 'EXECUTE') OR has_function_privilege('authenticated', v_oid, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = v_oid AND x.grantee = 0) THEN
      RAISE EXCEPTION 'lacrado510_pos: % executavel por anon/authenticated/PUBLIC', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  v_oid := to_regprocedure('public._lacrado_grade_canon(jsonb,integer)');
  IF has_function_privilege('anon', v_oid, 'EXECUTE') OR has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'lacrado510_pos: _lacrado_grade_canon executavel por anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('ocs_p_acabado_itens',         'trg_aab_lacrado_pedido',    'fn_lacrado_oc_item',          31),
      ('ocs_importado_itens',         'trg_aab_lacrado_pedido',    'fn_lacrado_oc_item',          31),
      ('produtos_acabados',           'trg_aab_lacrado_produto',   'fn_lacrado_produto',          19),
      ('produtos_importados',         'trg_aab_lacrado_produto',   'fn_lacrado_produto',          19),
      ('produtos_acabados',           'trg_aab_lacrado_produto_excluir', 'fn_lacrado_produto_excluir', 11),
      ('produtos_importados',         'trg_aab_lacrado_produto_excluir', 'fn_lacrado_produto_excluir', 11),
      ('produto_acabado_variantes',   'trg_aab_lacrado_var_antes', 'fn_lacrado_variantes_antes',  31),
      ('produto_importado_variantes', 'trg_aab_lacrado_var_antes', 'fn_lacrado_variantes_antes',  31),
      ('produto_acabado_variantes',   'trg_zy_lacrado_var_depois', 'fn_lacrado_variantes_depois', 29),
      ('produto_importado_variantes', 'trg_zy_lacrado_var_depois', 'fn_lacrado_variantes_depois', 29)
    ) AS x(tabela, nome, funcao, tipo) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = to_regclass('public.' || r.tabela) AND g.tgname = r.nome AND NOT g.tgisinternal
                     AND g.tgenabled = 'O' AND g.tgfoid = to_regprocedure('public.' || r.funcao || '()') AND g.tgtype = r.tipo) THEN
      RAISE EXCEPTION 'lacrado510_pos: gatilho % em % ausente ou divergente', r.nome, r.tabela USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
