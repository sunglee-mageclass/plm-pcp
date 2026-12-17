-- E1 / Debugger 2a rodada (C-054, 17/dez): o SALVAR do Plan. Tecido DERIVA o plano de TODO card interno da colecao e nao carimba autor falso. Achado do Debugger (NAV-5 + verificacao V5-): uma aba do Plan. Tecido com a
-- LISTA DE CARDS velha (a lista `plan-tecido-modelos` nao era recarregada quando outra pessoa salvava) monta a arvore com o pc/a grade de ANTES de um card que ela NAO tocou; o Salvar unico (`_salvar_plan_tecido_cards_core`)
-- apaga e reinsere TODAS as variantes do plano como a aba mandou e so derivava (card -> plano) os cards de `_cards` = os que a aba tocou. Resultado: o plano da vaga ficava com o pc VELHO (18) enquanto o card tinha 74
-- confirmado, e a PREVIA DO PEDIDO (que le o plano) subestimava a compra (-67,2 m no caso do Debugger); e `_e1_plano_marcas_aplicar` carimbava `grade_total_por` = quem salvou a aba velha (autor FALSO, contra a regra do dono
-- "toda acao deixa AUTOR e hora": o autor era de quem NAO tocou na vaga) e perdia a marca da sobra confirmada na copia do plano.
-- O QUE FAZ (2 CREATE OR REPLACE; nenhum objeto novo, nenhum dado muda ao aplicar; assinaturas, ACL e atributos IGUAIS):
--   1) public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean): na vaga COM card INTERNO desta colecao cujo card NAO esta na lista `_cards` do Salvar unico, NAO carimba autor (grade_total_por/em), NAO limpa a marca da sobra
--      (sobra_confirmada_por/em) e NAO recusa: as 4 colunas voltam IGUAIS as da foto de antes do core (sem linha na foto = nulas) - o card manda, pela derivacao do item 2. A lista chega na chave reservada `_cards` do JSONB
--      da foto (`_antes`; as chaves da foto sao `slot|tipo|numero|cor`, nunca colidem) - SEM a chave (o Salvar VELHO `salvar_plan_tecido`, que nao deriva depois) o comportamento e o de sempre; vaga SEM card, vaga de card
--      de `_cards` e vaga de card de outra colecao/nao interno seguem a regra de sempre. A ASSINATURA nao muda (sem sobrecarga nova: o `_down` da 176000, o harness e os pinos de md5 seguem por assinatura).
--   2) public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb): (a) passa a lista de `_cards` (os modelo_id que passaram o IDOR = as chaves de `v_estado`) na chave `_cards` da foto; (b) DEPOIS dos cards gravados, em vez
--      de derivar so os de `_cards` (`v_validos`), deriva (`_e1_plano_derivar`) TODO card interno desta colecao que tem vaga neste plano (mesmo criterio de elegibilidade do `v_estado`: loja, colecao, interno; ordem de id).
--      A R5 da derivacao garante que uma vaga ja igual ao card NAO faz DML nem trava/bump (2a chamada = so leitura): o Salvar normal custa so a leitura (medido: 193 cards = ~120 ms na 1a passada, ~55 ms depois);
--      o que difere do card (a copia velha da aba) volta a ser o card. Os avisos `distribuicao_refeita` da derivacao agora podem ser de um card que a aba nao tocou (continuam sem duplicar).
-- ORDEM DE TRAVAS (ordem unica do Salvar: colecoes FOR UPDATE -> advisory do CARD -> modelos -> cad -> filhas -> plan_tecido -> materiais): NENHUMA trava nova e nenhuma ordem nova. A derivacao dos cards que a aba nao tocou roda
--   com `colecoes` JA travada (a 1a trava, no inicio da funcao) e nunca trava `modelos` (so le o card e o BOM e escreve a copia do plano) - nao ha espera por `modelos` depois de `plan_tecido`. Um Salvar do card pelo
--   Planejamento (modelos primeiro) concorrente continua com o residual aceito de sempre (40P01 detectado, sem perda).
-- GUARDA (idempotente: aplicar de novo e no-op): cada funcao no ANTES (o DEPOIS da 20261231176000) ou no DEPOIS; outro texto = P0001 `deriva350_fn` e nada muda. As 2 dependencias que o novo comportamento usa
--   (`_e1_plano_derivar` = R5/R5c da 176000 e `_salvar_plan_tecido_core` = o core que apaga e reinsere) no md5 COMPLETO: outro texto = P0001 `deriva350_dep`. Pos-condicao: md5 DEPOIS das 2, ACL/atributos iguais, 1 assinatura
--   por nome, o texto novo cita a chave `_cards` e a derivacao de todos os cards.
-- TRAVAS: so catalogo (CREATE OR REPLACE FUNCTION); nenhuma trava de tabela, nada em auth/storage/realtime. Pode rodar a QUALQUER hora (como a 330000).
-- DEPLOY: banco ANTES do site, no kit conjunto do Deploy A, DEPOIS da 340000 (... 330000 -> 340000 -> 350000 -> SITE). Site velho + banco novo: inofensivo (o Salvar velho do plano `salvar_plan_tecido` nao muda; o Salvar unico
--   da tela nova so ganha a derivacao dos outros cards). Site novo + banco velho: o defeito de antes (so a tela, com a lista de cards recarregada, protege).
-- VOLTA (LIFO; o SITE volta PRIMEIRO): SITE -> 20261231350000_e1_plano_deriva_todos_down (devolve o texto de antes das 2 funcoes; nenhum dado) ANTES do 20261231340000_e1_proporcao_marca_down. Nenhum dado gravado volta sozinho
--   (os planos derivados continuam derivados). COM A 350000 VIVA RECUSA: 20261231176000_e1_sobra_gravar_down (guarda md5: so aceita o ANTES/DEPOIS da 176000 destas 2 funcoes) - desfazer a 350000 antes.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza). Gerada por script fora do git; os 2 md5 DEPOIS foram PROVADOS aplicando numa txn revertida.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)
--     ANTES  f236d2ac512b87960080a271deb02011 (= o DEPOIS da 20261231176000)
--     DEPOIS defbeb0622777f2ba69b49590116074d
--   public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)
--     ANTES  87a4c6db1c0680e9173a68677cb4e41a (= o DEPOIS da 20261231176000)
--     DEPOIS 21f514d8aac690c1ca460e76a6f6adf7
--   dependencias (md5 COMPLETO exigido pela guarda):
--     public._e1_plano_derivar(uuid)   72688bd82af293ec076255ae41e08e23   - a derivacao card -> plano (176000): R5 (vaga igual = nenhuma DML) e R5c (so trava `colecoes`, ja travada)
--     public._salvar_plan_tecido_core(uuid,jsonb,integer)   36c7e23f13c63474d32177d2226b9694   - o core que apaga e reinsere a arvore inteira (20261114130000)
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: as 2 funcoes no ANTES ou no DEPOIS; as 2 dependencias no md5 completo
-- ======================================================================================================================================
DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_plano_derivar(uuid)', '72688bd82af293ec076255ae41e08e23'),
      ('public._salvar_plan_tecido_core(uuid,jsonb,integer)', '36c7e23f13c63474d32177d2226b9694')
    ) AS f(sig, esperado)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.esperado THEN
      RAISE EXCEPTION 'deriva350_dep: % com texto inesperado (md5 %) - aplique a 20261231130000..176000 / outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)', 'f236d2ac512b87960080a271deb02011', 'defbeb0622777f2ba69b49590116074d'),
      ('public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)', '87a4c6db1c0680e9173a68677cb4e41a', '21f514d8aac690c1ca460e76a6f6adf7')
    ) AS f(sig, antes, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'deriva350_fn: % com texto inesperado (md5 %) - nao sobrescrevo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- ACL/atributos de antes (a pos-condicao prova que nao mudaram)
  PERFORM set_config('app.deriva350_antes', (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text, ';' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.oid IN (to_regprocedure('public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)'), to_regprocedure('public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)'))), true);
END
$guarda$;

-- ======================================================================================================================================
-- 1) AS 2 FUNCOES
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._e1_plano_marcas_aplicar(_colecao_id uuid, _antes jsonb, _arvore jsonb, _recusar boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_agora timestamptz := clock_timestamp();
  v_tenant uuid;
  v_tams text[];
  v_conf jsonb;
  r record;
  a jsonb;
  v_chave text;
  v_prop jsonb;
  v_tipo text;
  v_ok boolean;
  v_pedida boolean;
  v_mudou boolean;
  v_sp uuid;
  v_se timestamptz;
  v_tp uuid;
  v_te timestamptz;
  v_soma numeric;
  v_cor text;
  v_cards jsonb;
  v_deriva boolean;
BEGIN
  -- [E1 delta da sobra, 16/dez, 13.2/13.7] Depois do core do Salvar do plano (que apaga e reinsere as variantes: as 4 colunas voltam NULAS), devolve as MARCAS do Tecido 1 de cada vaga da colecao, por chave
  -- `slot_id|tipo|numero|variante_tecido_id (ou c:<cor> / a:<apelido>)`, a partir da FOTO de antes do core (`_antes`) e dos `confirma_sobra` do `_arvore`:
  --  * autor do total: o da foto se o total e o mesmo; senao (auth.uid(), now()) quando total > 0;
  --  * confirmacao: NULA quando a linha nao esta na forma da sobra aceita (tamanhos = conta nova e 0 < total - soma < S, com a proporcao da vaga ou, com card, a do card); `confirma_sobra = true` no `_arvore` = marca NOVA
  --    (auth.uid(), clock_timestamp()) + 1 linha de auditoria, SO para a vaga SEM card (a vaga COM card confirma pelo `_cards` do Salvar unico, que audita no gravador: no `_arvore` a confirmacao dela e IGNORADA - senao
  --    a marca nasceria sem auditoria e o card a herdaria pela copia); foto com marca e (total, grades, proporcao) iguais = marca restaurada;
  --  * vaga SEM card cuja sobra aceita MUDOU nesta gravacao (ou nasceu) e nao foi confirmada = P0001 `sobra_nao_confirmada: vaga <slot_id> v<ordem> total T sobra S` (nada fica gravado: a txn inteira cai) quando
  --    `_recusar` (o Salvar unico); com `_recusar` falso (o Salvar velho do plano) NAO recusa: so devolve as marcas das linhas cuja grade nao mudou e a sobra mudada sem confirmar fica sem marca;
  --    linha nao mexida passa como esta (marca nula); vaga COM card: o card manda (a derivacao espelha as marcas dele no plano).
  --  [C-054, Debugger r2, 17/dez] vaga COM card INTERNO desta colecao cujo card NAO esta em `_cards` (a foto `_antes` traz a lista na chave reservada `_cards`, posta pelo Salvar unico; sem a chave = o Salvar velho do
  --    plano, que fica como era): a aba NAO tocou nessa vaga e o que ela mandou pode ser a leitura VELHA do card (lista de cards desatualizada) - nao e acao de quem salvou. Aqui NAO se carimba autor, NAO se limpa
  --    marca e NAO se recusa: as 4 colunas voltam IGUAIS as da foto (sem linha na foto = nulas); quem decide o plano dessa vaga e o card, pela derivacao (`_e1_plano_derivar`) que o Salvar unico roda logo depois
  --    para TODO card da colecao. Vaga de card de OUTRA colecao/nao interno (a derivacao nao a cobre) e a de `_cards` seguem a regra de sempre.
  SELECT c.tenant_id INTO v_tenant FROM public.colecoes c WHERE c.id = _colecao_id;
  IF v_tenant IS NULL THEN
    RETURN;
  END IF;
  v_tams := public._e1_tamanhos_loja(v_tenant);
  v_cards := CASE WHEN jsonb_typeof(_antes -> '_cards') = 'array' THEN _antes -> '_cards' END;
  -- os `confirma_sobra = true` do _arvore, por chave (so vaga com id: a vaga nova sem id nao tem como casar)
  SELECT coalesce(jsonb_object_agg(x.k, true), '{}'::jsonb) INTO v_conf
    FROM (SELECT (sl.value ->> 'id') || '|' || coalesce(nullif(m.value ->> 'tipo', ''), 'tecido') || '|' || coalesce((m.value ->> 'numero')::integer, 1)::text || '|'
                 || coalesce(nullif(v.value ->> 'variante_tecido_id', ''), 'c:' || nullif(v.value ->> 'cor_id', ''), 'a:' || nullif(v.value ->> 'cor_apelido_id', '')) AS k
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_arvore -> 'subcolecoes') = 'array' THEN _arvore -> 'subcolecoes' ELSE '[]'::jsonb END) AS sc(value)
            CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(sc.value -> 'linhas') = 'array' THEN sc.value -> 'linhas' ELSE '[]'::jsonb END) AS ln(value)
            CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(ln.value -> 'slots') = 'array' THEN ln.value -> 'slots' ELSE '[]'::jsonb END) AS sl(value)
            CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(sl.value -> 'materiais') = 'array' THEN sl.value -> 'materiais' ELSE '[]'::jsonb END) AS m(value)
            CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(m.value -> 'variantes') = 'array' THEN m.value -> 'variantes' ELSE '[]'::jsonb END) AS v(value)
           WHERE jsonb_typeof(sl.value) = 'object' AND nullif(sl.value ->> 'id', '') IS NOT NULL AND (v.value -> 'confirma_sobra') = 'true'::jsonb) x
   WHERE x.k IS NOT NULL;
  FOR r IN
    SELECT pv.id, s.id AS slot_id, s.modelo_id, s.proporcoes AS s_prop, s.tamanho_tipo AS s_tipo, mo.proporcoes AS m_prop, mo.tamanho_tipo AS m_tipo, mo.colecao_id AS m_col, mo.origem AS m_origem,
           pm.tipo, pm.numero, pv.ordem, pv.variante_tecido_id, pv.cor_id, pv.cor_apelido_id, pv.grades, pv.grade_total,
           pv.sobra_confirmada_por AS sp, pv.sobra_confirmada_em AS se, pv.grade_total_por AS tp, pv.grade_total_em AS te
      FROM public.plan_tecido p
      JOIN public.plan_tecido_subcolecoes ps ON ps.plan_id = p.id
      JOIN public.plan_tecido_linhas l ON l.sub_id = ps.id
      JOIN public.plan_tecido_slots s ON s.linha_ref_id = l.id
      JOIN public.plan_tecido_materiais pm ON pm.slot_id = s.id AND pm.tipo = 'tecido' AND pm.numero = 1
      JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id
      LEFT JOIN public.modelos mo ON mo.id = s.modelo_id AND mo.tenant_id = p.tenant_id
     WHERE p.colecao_id = _colecao_id AND p.tenant_id = v_tenant
     ORDER BY s.slot_index, s.id, pv.ordem, pv.id
  LOOP
    v_chave := r.slot_id::text || '|' || r.tipo || '|' || r.numero::text || '|' || coalesce(r.variante_tecido_id::text, 'c:' || r.cor_id::text, 'a:' || r.cor_apelido_id::text);
    a := CASE WHEN v_chave IS NULL THEN NULL ELSE _antes -> v_chave END;
    -- a proporcao e o tipo de tamanho da vaga (com card: os do card)
    v_prop := CASE WHEN r.modelo_id IS NOT NULL AND r.m_prop IS NOT NULL THEN r.m_prop ELSE r.s_prop END;
    v_tipo := CASE WHEN r.modelo_id IS NOT NULL THEN r.m_tipo ELSE r.s_tipo END;
    v_ok := public._e1_sobra_aceita(r.grades, r.grade_total, coalesce(v_prop, '{}'::jsonb), v_tams, v_tipo);
    -- a confirmacao do `_arvore` so vale para a vaga SEM card (a do card e do `_cards`, que audita)
    v_pedida := v_chave IS NOT NULL AND r.modelo_id IS NULL AND coalesce((v_conf ->> v_chave)::boolean, false);
    -- C-054: a vaga do card de fora de `_cards` (que a derivacao reescreve logo depois) devolve as 4 colunas como estavam na foto
    v_deriva := v_cards IS NOT NULL AND r.modelo_id IS NOT NULL AND r.m_col IS NOT DISTINCT FROM _colecao_id AND coalesce(r.m_origem, 'interno') = 'interno' AND NOT jsonb_exists(v_cards, r.modelo_id::text);
    -- quem/quando colocou o total: o da foto se o total e o mesmo; senao quem salvou agora (total > 0)
    IF v_deriva THEN
      v_tp := nullif(a ->> 'tp', '')::uuid;
      v_te := nullif(a ->> 'te', '')::timestamptz;
    ELSIF a IS NOT NULL AND (a ->> 't')::integer IS NOT DISTINCT FROM r.grade_total THEN
      v_tp := nullif(a ->> 'tp', '')::uuid;
      v_te := nullif(a ->> 'te', '')::timestamptz;
    ELSIF r.grade_total > 0 THEN
      v_tp := v_uid;
      v_te := now();
    ELSE
      v_tp := NULL;
      v_te := NULL;
    END IF;
    v_sp := NULL;
    v_se := NULL;
    IF v_deriva THEN
      v_sp := nullif(a ->> 'sp', '')::uuid;
      v_se := nullif(a ->> 'se', '')::timestamptz;
    ELSIF v_ok AND v_pedida THEN
      v_sp := v_uid;
      v_se := v_agora;
    ELSIF v_ok AND a IS NOT NULL AND (a ->> 'se') IS NOT NULL AND (a ->> 't')::integer IS NOT DISTINCT FROM r.grade_total AND (a -> 'g') IS NOT DISTINCT FROM r.grades
          AND (a -> 'p') IS NOT DISTINCT FROM coalesce(v_prop, '{}'::jsonb) THEN
      v_sp := nullif(a ->> 'sp', '')::uuid;
      v_se := (a ->> 'se')::timestamptz;
    ELSIF v_ok AND r.modelo_id IS NULL THEN
      -- vaga SEM card: sobra aceita, sem confirmacao e sem marca valida da foto; se a linha MUDOU (ou nasceu) nesta gravacao, nao fica gravada sem confirmar
      v_mudou := a IS NULL OR (a ->> 't')::integer IS DISTINCT FROM r.grade_total OR (a -> 'g') IS DISTINCT FROM r.grades OR (a -> 'p') IS DISTINCT FROM coalesce(v_prop, '{}'::jsonb);
      IF v_mudou AND coalesce(_recusar, true) THEN
        SELECT coalesce(sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) ELSE 0 END), 0) INTO v_soma
          FROM jsonb_each(CASE WHEN jsonb_typeof(r.grades) = 'object' THEN r.grades ELSE '{}'::jsonb END) AS ce;
        RAISE EXCEPTION 'sobra_nao_confirmada: vaga % v% total % sobra %', r.slot_id, r.ordem, r.grade_total, (r.grade_total - v_soma)::integer USING ERRCODE = 'P0001';
      END IF;
    END IF;
    IF (r.sp, r.se, r.tp, r.te) IS DISTINCT FROM (v_sp, v_se, v_tp, v_te) THEN
      UPDATE public.plan_tecido_variantes
         SET sobra_confirmada_por = v_sp, sobra_confirmada_em = v_se, grade_total_por = v_tp, grade_total_em = v_te
       WHERE id = r.id;
    END IF;
    IF v_ok AND v_pedida THEN
      SELECT concat_ws(' - ', coalesce(c.nome, pc.nome), coalesce(ap.nome, pap.nome)) INTO v_cor
        FROM (SELECT 1) AS one
        LEFT JOIN public.variantes_tecido vt ON vt.id = r.variante_tecido_id
        LEFT JOIN public.cores c ON c.id = vt.cor_id
        LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id
        LEFT JOIN public.cores pc ON pc.id = r.cor_id
        LEFT JOIN public.cores_apelido pap ON pap.id = r.cor_apelido_id;
      SELECT coalesce(sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) ELSE 0 END), 0) INTO v_soma
        FROM jsonb_each(CASE WHEN jsonb_typeof(r.grades) = 'object' THEN r.grades ELSE '{}'::jsonb END) AS ce;
      PERFORM public._e1_audit_sobra(v_tenant, 'plan_tecido_variantes', 'Plan. Tecido', r.slot_id, r.ordem, v_cor, r.grade_total, (r.grade_total - v_soma)::integer, r.grades);
    END IF;
  END LOOP;
END
$function$
;

CREATE OR REPLACE FUNCTION public._salvar_plan_tecido_cards_core(_colecao_id uuid, _arvore jsonb, _rev_base integer, _cards jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_arr jsonb;
  r record;
  e jsonb;
  a jsonb;
  g jsonb;
  v_estado jsonb := '{}'::jsonb;
  v_feitos uuid[] := '{}'::uuid[];
  v_mid uuid;
  v_slot uuid;
  v_motivo text;
  v_res jsonb;
  v_pulados jsonb := '[]'::jsonb;
  v_avisos jsonb := '[]'::jsonb;
  v_nome text;
  v_cor text;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_antes jsonb;
BEGIN
  -- E1 T4 / desenho 5.3: o SALVAR UNICO do Plan. Tecido = a arvore (plano) + os cards mexidos, numa transacao so (tudo ou nada). `_cards` = [{slot_id, modelo_id, proporcoes, confirmar, materiais:[...]}]
  -- (so as vagas mexidas; `materiais` = a lista de blocos do aplicar de hoje, com pc por cor e SEM tamanhos - o banco destrincha pela conta unica; `grades` so na cor distribuida por loja).
  -- ORDEM UNICA DE TRAVAS (rulings 30 e 35): colecoes (plano; FOR UPDATE SEMPRE - a _salvar_plan_tecido_core so o faz com `_rev_base`, e sem ele a 1a trava seria a do gatilho de bump,
  -- plan_tecido -> colecoes, a ordem INVERSA) -> advisory do CARD (`cad:modelo_id:<id>`, a do Enviar a Explosao/excluir_cad/aprovar M.O.; em ordem de id) -> modelos de cada card (FOR UPDATE, em
  -- ordem de id: dois Salvares nunca se cruzam em card) -> cad (so quando renumera; dentro da funcao unica) -> filhas do card -> plan_tecido -> materiais.
  -- Residual ACEITO (como a R4): um Salvar do card pelo Planejamento (modelos primeiro) concorrente, na MESMA colecao, pode levar 40P01 - detectado, sem perda; a tela traduz.
  --  1) trava a colecao e os cards (ids em ordem); le o estado de cada um (lancado, enviado_cad, custo_fechado_em) JA com a trava;
  --  2) _salvar_plan_tecido_core(colecao, arvore, rev_base): a trava otimista de hoje (P0409 com `_rev_base` velho = NADA gravado) e a arvore;
  --  3) por card (em ordem de modelo_id): card de outra loja/colecao, nao interno, ou sem a vaga (slot_id) NESTE plano = IGNORADO (IDOR; nem pulado, nem erro); card travado
  --     (lancado | enviado_cad | custo_fechado) = PULADO com o motivo, sem erro (nenhuma escrita no card - nem ligar forros); senao _e1_card_gravar_do_plano;
  --  [E1 delta da sobra, 16/dez, 13.2] as MARCAS das variantes do Tecido 1 do plano (autor do total e confirmacao da sobra): o Salvar do plano apaga e reinsere as variantes, entao (1) ANTES do core o servidor
  --     fotografa {total, grades, proporcao, as 4 colunas} por vaga|tipo|numero|cor e (2) DEPOIS do core `_e1_plano_marcas_aplicar` as devolve (restaura a marca igual, carimba o autor do total mudado, grava a
  --     confirmacao pedida no `_arvore` SO para a vaga SEM card, e recusa a vaga SEM card com sobra mudada e sem confirmacao); (3) os cards passam `confirma_sobra` do payload (a vaga COM card confirma por aqui, que audita);
  --     (4) a derivacao espelha as marcas do card no plano.
  --  4) a derivacao do plano de TODO card INTERNO desta colecao que tem vaga neste plano - os de `_cards` (inclusive os pulados) E os que a aba nao tocou [C-054, Debugger r2, 17/dez]: o core apagou e reinseriu
  --     TODAS as variantes como a aba mandou, e uma aba com a lista de cards velha manda a cor de um card que ela nao tocou com o pc/a grade de ANTES; o plano de TODO card volta a ser o do card (2a chamada = nenhuma DML, R5);
  --     o `_e1_plano_marcas_aplicar` recebe a lista dos cards de `_cards` na chave `_cards` da foto e nao carimba autor nem limpa marca nas vagas dos outros;
  --  5) devolve {plan_rev (o novo), arvore (a de hoje, na ordem de slot_index), pulados [{modelo_id, motivo}], avisos (R8)}.
  -- Avisos R8: {tipo:'grade_refeita', modelo_id, nome, variante_numero, cor, antes:{grades,total}, depois:{grades,total}} so quando a cor estava FORA da proporcao antes (a conta unica
  -- substituiu uma grade feita a mao) e {tipo:'distribuicao_refeita', modelo_id, nome, cor} (P1 = A, vem da derivacao).
  SELECT c.tenant_id INTO v_tenant
    FROM public.colecoes c
   WHERE c.id = _colecao_id AND (c.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Coleção não encontrada ou sem permissão.';
  END IF;
  v_arr := CASE WHEN jsonb_typeof(_cards) = 'array' THEN _cards ELSE '[]'::jsonb END;

  -- ruling 35: a chave do CARD (`cad:modelo_id:<id>`, a MESMA do enforce_unique_fk de cad.modelo_id, do enviar_modelo_para_cad, do excluir_cad e do aprovar M.O.) de cada card candidato, EM ORDEM DE ID,
  -- DEPOIS de `colecoes` e ANTES de `modelos` (e do `cad`): quem toma `modelos` antes dela (nos outros caminhos ela vem 1a) cruzaria AB/BA com o Enviar a Explosao (CAD existente) = 40P01 e o
  -- Salvar inteiro cairia. Ordem: colecoes -> advisory do card -> modelos -> cad -> filhas -> plan_tecido -> materiais.
  FOR r IN
    SELECT mo.id FROM public.modelos mo
     WHERE mo.tenant_id = v_tenant AND mo.colecao_id = _colecao_id AND coalesce(mo.origem, 'interno') = 'interno'
       AND mo.id IN (SELECT CASE WHEN (x.value ->> 'modelo_id') ~* v_uuid THEN (x.value ->> 'modelo_id')::uuid END FROM jsonb_array_elements(v_arr) AS x(value) WHERE jsonb_typeof(x.value) = 'object')
     ORDER BY mo.id
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || r.id::text));
  END LOOP;

  FOR r IN
    SELECT mo.id, coalesce(mo.lancado, false) AS lancado, coalesce(mo.enviado_cad, false) AS enviado, (mo.custo_fechado_em IS NOT NULL) AS fechado
      FROM public.modelos mo
     WHERE mo.tenant_id = v_tenant AND mo.colecao_id = _colecao_id AND coalesce(mo.origem, 'interno') = 'interno'
       AND mo.id IN (SELECT CASE WHEN (x.value ->> 'modelo_id') ~* v_uuid THEN (x.value ->> 'modelo_id')::uuid END FROM jsonb_array_elements(v_arr) AS x(value) WHERE jsonb_typeof(x.value) = 'object')
     ORDER BY mo.id
       FOR UPDATE OF mo
  LOOP
    v_estado := v_estado || jsonb_build_object(r.id::text,
      CASE WHEN r.lancado THEN 'lancado' WHEN r.enviado THEN 'enviado_cad' WHEN r.fechado THEN 'custo_fechado' ELSE '' END);
  END LOOP;

  -- [E1 delta da sobra] a foto das marcas do Tecido 1 da colecao, ANTES do core (que apaga e reinsere as variantes do plano)
  SELECT coalesce(jsonb_object_agg(y.k, y.v), '{}'::jsonb) INTO v_antes
    FROM (SELECT DISTINCT ON (z.k) z.k, z.v
            FROM (SELECT s.id::text || '|' || pm.tipo || '|' || pm.numero::text || '|' || coalesce(pv.variante_tecido_id::text, 'c:' || pv.cor_id::text, 'a:' || pv.cor_apelido_id::text) AS k,
                         jsonb_build_object('t', pv.grade_total, 'g', pv.grades, 'p', coalesce(CASE WHEN s.modelo_id IS NOT NULL AND mo.proporcoes IS NOT NULL THEN mo.proporcoes ELSE s.proporcoes END, '{}'::jsonb),
                                            'sp', pv.sobra_confirmada_por, 'se', pv.sobra_confirmada_em, 'tp', pv.grade_total_por, 'te', pv.grade_total_em) AS v,
                         pv.ordem AS ord, pv.id AS pid
                    FROM public.plan_tecido p
                    JOIN public.plan_tecido_subcolecoes ps ON ps.plan_id = p.id
                    JOIN public.plan_tecido_linhas l ON l.sub_id = ps.id
                    JOIN public.plan_tecido_slots s ON s.linha_ref_id = l.id
                    JOIN public.plan_tecido_materiais pm ON pm.slot_id = s.id AND pm.tipo = 'tecido' AND pm.numero = 1
                    JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id
                    LEFT JOIN public.modelos mo ON mo.id = s.modelo_id AND mo.tenant_id = p.tenant_id
                   WHERE p.colecao_id = _colecao_id AND p.tenant_id = v_tenant) z
           WHERE z.k IS NOT NULL
           ORDER BY z.k, z.ord, z.pid) y;
  PERFORM public._salvar_plan_tecido_core(_colecao_id, _arvore, _rev_base);
  PERFORM public._e1_plano_marcas_aplicar(_colecao_id, v_antes || jsonb_build_object('_cards', (SELECT coalesce(jsonb_agg(k.k ORDER BY k.k), '[]'::jsonb) FROM jsonb_object_keys(v_estado) AS k(k))), _arvore, true);

  FOR e IN
    SELECT x.value
      FROM jsonb_array_elements(v_arr) WITH ORDINALITY AS x(value, n)
     WHERE jsonb_typeof(x.value) = 'object' AND (x.value ->> 'modelo_id') ~* v_uuid
     ORDER BY (x.value ->> 'modelo_id')::uuid, x.n
  LOOP
    v_mid := (e ->> 'modelo_id')::uuid;
    CONTINUE WHEN NOT jsonb_exists(v_estado, v_mid::text);   -- outra loja/colecao ou nao interno
    CONTINUE WHEN v_mid = ANY (v_feitos);                    -- o mesmo card 2x em `_cards`: vale o 1o
    -- a vaga DESTE plano que tem o card (e, se veio slot_id, tem de ser essa)
    v_slot := NULL;
    IF nullif(e ->> 'slot_id', '') IS NULL OR (e ->> 'slot_id') ~* v_uuid THEN
      SELECT s.id INTO v_slot
        FROM public.plan_tecido_slots s
        JOIN public.plan_tecido_linhas l ON l.id = s.linha_ref_id
        JOIN public.plan_tecido_subcolecoes ps ON ps.id = l.sub_id
        JOIN public.plan_tecido p ON p.id = ps.plan_id
       WHERE p.colecao_id = _colecao_id AND p.tenant_id = v_tenant AND s.modelo_id = v_mid
         AND (nullif(e ->> 'slot_id', '') IS NULL OR s.id = (e ->> 'slot_id')::uuid)
       ORDER BY s.slot_index, s.id
       LIMIT 1;
    END IF;
    CONTINUE WHEN v_slot IS NULL;
    v_feitos := v_feitos || v_mid;
    v_motivo := v_estado ->> v_mid::text;
    IF v_motivo <> '' THEN
      v_pulados := v_pulados || jsonb_build_array(jsonb_build_object('modelo_id', v_mid, 'motivo', v_motivo));
      CONTINUE;
    END IF;
    v_res := public._e1_card_gravar_do_plano(v_mid, e -> 'materiais', e -> 'proporcoes', coalesce(e ->> 'confirmar', '') = 'true', v_slot);
    SELECT mo.nome INTO v_nome FROM public.modelos mo WHERE mo.id = v_mid;
    FOR g IN SELECT x.value FROM jsonb_array_elements(coalesce(v_res -> 'refeitas', '[]'::jsonb)) AS x(value) WHERE coalesce(x.value ->> 'fora_antes', '') = 'true' LOOP
      SELECT concat_ws(' - ', c.nome, ap.nome) INTO v_cor
        FROM public.modelo_tecidos mt
        JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
        JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
        LEFT JOIN public.cores c ON c.id = vt.cor_id
        LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id
       WHERE mt.modelo_id = v_mid AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.ordem = (g ->> 'variante_numero')::integer
       ORDER BY mtv.id LIMIT 1;
      v_avisos := v_avisos || jsonb_build_array(jsonb_build_object(
        'tipo', 'grade_refeita', 'modelo_id', v_mid, 'nome', v_nome, 'variante_numero', g -> 'variante_numero', 'cor', v_cor,
        'antes', jsonb_build_object('grades', g #> '{antes,grades}', 'total', g #> '{antes,grade_total}'),
        'depois', jsonb_build_object('grades', g #> '{depois,grades}', 'total', g #> '{depois,grade_total}')));
    END LOOP;
    FOR a IN SELECT x.value FROM jsonb_array_elements(coalesce(v_res -> 'avisos', '[]'::jsonb)) AS x(value) LOOP
      IF NOT jsonb_contains(v_avisos, jsonb_build_array(a)) THEN
        v_avisos := v_avisos || jsonb_build_array(a);
      END IF;
    END LOOP;
  END LOOP;

  -- a derivacao do plano de TODO card INTERNO desta colecao com vaga neste plano (os gravados ja a fizeram: 2a chamada = nenhuma DML; os pulados e os que a aba NAO tocou: o plano deles volta a ser o do card - C-054).
  -- Mesmo criterio de elegibilidade do `v_estado` (loja, colecao, interno) menos o pertencer a `_cards`; ordem de id (determinista). TRAVAS: `colecoes` ja esta travada la em cima (FOR UPDATE, a 1a da ordem unica) e a
  -- derivacao so LE `modelos`/BOM e escreve a copia do plano (nunca trava `modelos`): nenhuma trava nova e nenhuma ordem nova. Os avisos `distribuicao_refeita` agora podem ser de um card que a aba nao tocou.
  FOR r IN
    SELECT DISTINCT s.modelo_id AS id
      FROM public.plan_tecido p
      JOIN public.plan_tecido_subcolecoes ps ON ps.plan_id = p.id
      JOIN public.plan_tecido_linhas l ON l.sub_id = ps.id
      JOIN public.plan_tecido_slots s ON s.linha_ref_id = l.id
      JOIN public.modelos mo ON mo.id = s.modelo_id AND mo.tenant_id = v_tenant AND mo.colecao_id = _colecao_id AND coalesce(mo.origem, 'interno') = 'interno'
     WHERE p.colecao_id = _colecao_id AND p.tenant_id = v_tenant AND s.modelo_id IS NOT NULL
     ORDER BY s.modelo_id
  LOOP
    FOR a IN SELECT x.value FROM jsonb_array_elements(coalesce(public._e1_plano_derivar(r.id), '[]'::jsonb)) AS x(value) LOOP
      IF NOT jsonb_contains(v_avisos, jsonb_build_array(a)) THEN
        v_avisos := v_avisos || jsonb_build_array(a);
      END IF;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object(
    'plan_rev', (SELECT c.plan_rev FROM public.colecoes c WHERE c.id = _colecao_id),
    'arvore', public._plan_tecido_arvore_core(_colecao_id),
    'pulados', v_pulados,
    'avisos', v_avisos);
END
$function$
;

-- ======================================================================================================================================
-- 2) POS-CONDICOES: md5 DEPOIS das 2, ACL/atributos iguais aos de antes, 1 assinatura por nome, o texto cita o que a migration traz
-- ======================================================================================================================================
DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)'))) IS DISTINCT FROM 'defbeb0622777f2ba69b49590116074d' THEN
    RAISE EXCEPTION 'deriva350_pos: public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean) nao ficou no DEPOIS esperado (defbeb0622777f2ba69b49590116074d)' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)'))) IS DISTINCT FROM '21f514d8aac690c1ca460e76a6f6adf7' THEN
    RAISE EXCEPTION 'deriva350_pos: public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb) nao ficou no DEPOIS esperado (21f514d8aac690c1ca460e76a6f6adf7)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text, ';' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.oid IN (to_regprocedure('public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)'), to_regprocedure('public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)'))) IS DISTINCT FROM current_setting('app.deriva350_antes', true) THEN
    RAISE EXCEPTION 'deriva350_pos: ACL/atributos das funcoes mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_e1_plano_marcas_aplicar', '_salvar_plan_tecido_cards_core')) <> 2 THEN
    RAISE EXCEPTION 'deriva350_pos: sobrecarga inesperada das funcoes' USING ERRCODE = 'P0001';
  END IF;
  IF strpos((SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)')), '_antes -> ''_cards''') = 0
     OR strpos((SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)')), 'jsonb_object_keys(v_estado)') = 0
     OR strpos((SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)')), 'public._e1_plano_derivar(r.id)') = 0 THEN
    RAISE EXCEPTION 'deriva350_pos: o texto novo nao traz a chave _cards / a derivacao de todos os cards' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
