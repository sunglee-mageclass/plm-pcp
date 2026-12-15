-- E1 - grade unica do card, T4 (BANCO): o SALVAR UNICO do Plan. Tecido (plano + cards mexidos numa transacao, card travado PULADO, "0 = x") e o aplicar antigo na regra do banco.
-- Desenho: docs/superpowers/specs/2026-12-15-e1-grade-unica-design.md (5.2, 5.3, 9) - plano: docs/superpowers/plans/2026-12-15-e1-grade-unica.md (T4; R2, R4, R5, R5b, R7, R8; rulings 16, 26, 28, 30).
-- GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b4.py (+ gen_b4_funcs.py): troca de texto EXATA sobre o vivo; nunca editar a mao.
--
-- O QUE MUDA (4 funcoes NOVAS + 4 CREATE OR REPLACE; nenhum dado, tabela, gatilho, policy ou coluna):
--   NOVAS:
--   1) public._e1_card_vinculos_oc(_slot_id uuid, _modelo uuid) RETURNS void   (DEFINER; REVOKE de PUBLIC, anon e authenticated + GRANT service_role). O trecho "PROPAGA a(s) OC(s) do plano p/ o
--      vinculo do Dev" do aplicar, MOVIDO sem mudar a regra (so a vaga com OC em plan_tecido_slot_oc; reescreve so as variantes que as OCs da vaga cobrem).
--   2) public._e1_card_gravar_do_plano(_modelo uuid, _materiais jsonb, _proporcoes jsonb, _confirmar boolean, _slot_id uuid) RETURNS jsonb   (idem ACL). O CORPO UNICO (R4) do Salvar unico, do aplicar
--      antigo e do criar card: foto do BOM; tecido/forro do BOM como hoje (consumo/loss ausente preserva); card INTERNO: cor do Tecido 1 com grade_total <= 0 SAI do BOM e da grade ("0 = x", SEM
--      excecao, D4) e as que ficam sao renumeradas 1..n na ordem do payload, a grade e a Programada seguem a COR (`de`); guarda "tiraria todas as cores / zeraria a grade" sem `_confirmar` (P0001,
--      hint plan_tecido_sobrescrita, a de hoje); cor distribuida por loja com tamanhos que nao somam o total = P0001 grade_nao_fecha ANTES de gravar; a grade vai por _e1_grade_gravar(..., 'pc_vale')
--      (a proporcao entra no card por ali, ANTES da derivacao do plano - ruling 26); depois _e1_card_ligar_forros, os vinculos de OC da vaga, tecidos_planejados (so se mudou) e a derivacao do plano.
--      Os vinculos de OC ja gravados acompanham a cor (mesmo numero novo) e saem junto da cor que saiu do bloco; o CAD ainda nao enviado ao corte acompanha a renumeracao por cor (ruling 32, bloco 5b). Devolve {refeitas, avisos}.
--   3) public._salvar_plan_tecido_cards_core(_colecao_id uuid, _arvore jsonb, _rev_base integer, _cards jsonb) RETURNS jsonb   (idem ACL). Trava `colecoes` (FOR UPDATE, SEMPRE), a chave do card (advisory `cad:modelo_id:<id>`, ordem de id) e os cards (FOR UPDATE, ordem de id)
--      -> _salvar_plan_tecido_core (a trava otimista P0409 de hoje: `_rev_base` velho = NADA gravado) -> por card: de outra loja/colecao, nao interno ou sem a vaga NESTE plano = IGNORADO (IDOR);
--      lancado | enviado_cad | custo_fechado = PULADO com o motivo (sem erro, sem escrever no card); senao _e1_card_gravar_do_plano -> a derivacao de todo card valido (inclusive os pulados).
--      Devolve {plan_rev, arvore, pulados:[{modelo_id, motivo}], avisos:[R8]}. Tudo ou nada.
--   4) public.salvar_plan_tecido_cards(_colecao_id uuid, _arvore jsonb, _rev_base integer, _cards jsonb) RETURNS jsonb   (DEFINER; REVOKE de PUBLIC e anon; GRANT authenticated e service_role).
--      O wrapper: os MESMOS portoes de salvar_plan_tecido (modulo criacao, _exige_modulos('otb'), _seg_exige_pagina('criacao_plan_tecido')) e depois o core.
--   REDEFINIDAS por troca de texto exata:
--   5) _plan_tecido_gravar_bom_core(uuid,jsonb) = CASCA de _e1_card_gravar_do_plano(_modelo, _materiais, NULL, true, NULL)   6) _plan_tecido_aplicar_ao_modelo_core: mantem as guardas de loja/lancado/
--      Explosao e passa a proporcao da vaga como `_proporcoes` (nao mais por UPDATE DEPOIS do BOM, que apagaria uma proporcao so digitada no Plan. Tecido), a guarda de sobrescrita e as OCs da vaga
--      moram na funcao unica   7) _plan_tecido_criar_card_core: o card nasce com modelos.proporcoes = a proporcao da vaga (payload, senao a da vaga salva) e, depois de ligar a vaga, deriva a copia
--      do plano   8) _e1_card_ligar_forros (da 140000; ruling 28 / P2 = A): so tecido nr >= 2 e forro; a ENTRETELA fica intocada (a redefinicao fica AQUI, por troca exata, em vez de regerar a 140000:
--      mexer na 140000 reescreveria o bloco dela do e1-dados e o `_down`, e a guarda da 150000 nao pina esta funcao - sem beneficio).
--   NAO muda: salvar_plan_tecido e _salvar_plan_tecido_core (a aba velha segue neles; testados INTOCADOS pela guarda md5 acima), _e1_plano_derivar (contrato da 150000), _e1_grade_gravar,
--   _e1_t1_compactar (o renumerar daqui e pelo payload, nao por esta), _plan_tecido_arvore_core (a ordem dos slots ja e por slot_index).
--   Quem chama o aplicar antigo: PlanTecidoSheet.tsx:1111 (auto-aplicar) e ModelCard.tsx:536 (Aplicar ao modelo) -> plan_tecido_aplicar_ao_modelo; criar card(s) do Plan. Tecido; a aba velha:
--   Salvar antigo (salvar_plan_tecido, intocado) + auto-aplicar antigo (cai nas funcoes novas: par pc x tamanhos que nao fecha vira pc + conta unica).
--
-- DEPLOY: banco ANTES do site (o site da T9 chama salvar_plan_tecido_cards). Ordem do kit: 130000 -> 140000 -> 150000 -> 160000 -> SITE. Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f
-- <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza). Janela banco -> site: a aba velha que aplica um card com `grade_total` que nao fecha com os tamanhos passa a ter a grade refeita
-- pela conta unica (e uma cor a 0 pc SAI do card), e o texto de `grade_nao_fecha` chega cru ate a T9 traduzir: banco e site no MESMO horario.
-- CORPOS VALIDADOS: sem `SET LOCAL check_function_bodies = off` (as novas sao criadas ANTES dos cores que as chamam; erro de sintaxe plpgsql aborta a ida). As mensagens P0001 da guarda de sobrescrita
-- levam acento (iguais as de hoje: P0001 = 400, nao ha o problema do 5xx).
-- TRAVAS: SO catalogo (4 CREATE FUNCTION + 4 CREATE OR REPLACE + ACL). Nenhuma trava de tabela de public, nada em auth/storage/realtime. lock_timeout 1500ms: 55P03 ou 40P01 = nada mudou,
-- rodar de novo. Qualquer hora. EM USO o Salvar unico trava a linha da colecao (e a dos cards mexidos) e pode esperar alguns ms um Salvar do Plan. Tecido na mesma colecao.
-- ORDEM UNICA DE TRAVAS (rulings 30, 35, 36): colecoes (plano) -> advisory do CARD (`cad:modelo_id:<id>`, em ordem de id - a mesma chave do Enviar a Explosao/excluir_cad/aprovar M.O./aplicar antigo, que a tomam
-- ANTES de `modelos`) -> modelos (card, ordem de id) -> cad (so ao renumerar) -> filhas do card -> plan_tecido -> materiais. O aplicar antigo (_plan_tecido_aplicar_ao_modelo_core) toma a chave do card e RELE
-- lancado/enviado_cad com FOR UPDATE antes de reescrever o BOM (o criar card so mexe em card NOVO: nada a serializar). RESIDUAL ACEITO (como a R4): um Salvar do card pelo Planejamento
-- (modelos primeiro) na MESMA colecao no mesmo instante de um Salvar do Plan. Tecido pode levar 40P01 - detectado, sem perda; a tela (T9/T10) traduz em "Outra pessoa salvou ao mesmo tempo".
-- R7 (renumeracao) + ruling 32: so card interno; a grade vai pelo payload (`de`); o CAD do card ainda NAO enviado ao corte acompanha, POR COR (variante_tecido_id): a cor que saiu perde a linha do CAD e a
-- da grade do CAD, as outras vao para o `ordem` novo do BOM com a grade do CAD (2 fases, UNIQUE cad_id x variante_numero), cor so do CAD (divergencia legada) fica intocada e NAO recusa (ao contrario da
-- _e1_t1_compactar, que recusa cad_diverge) - so e movida para um numero livre se o numero dela for destino de outra cor (nunca 23505). Sem isto o CAD guardaria os numeros antigos e o Enviar a Explosao
-- (que com CAD existente NAO o reescreve) cortaria a cor errada. Trava a linha do `cad` (FOR NO KEY UPDATE) depois de `modelos`, com a chave do card ja tomada antes (ruling 35: sem AB/BA com o Enviar). CAD ja enviado ao corte, ou com cq/direcionamento do CAD, + renumeracao = P0001 renumerar_bloqueado. Valores (pecas) do CAD nao sao mexidos: quem os regrava e o Salvar do CAD.
-- Idempotente: a guarda aceita os 4 cores TODOS no ANTES (com as 4 novas AUSENTES) ou TODOS no DEPOIS (com as 4 novas no DEPOIS); qualquer outro estado = P0001 e1b4_dep e nada muda.
-- EFEITOS PARA O DONO: (a) 0 pc no Plan. Tecido (ou "x") tira a cor do card e renumera as seguintes com a grade (sem excecao: todas a 0 = card sem cores de tecido, com a confirmacao de hoje);
-- (b) mudar o pc/a proporcao de uma cor que estava FORA da proporcao (grade feita a mao) a refaz pela conta unica e o Salvar avisa (grade_refeita); (c) card lancado/na Explosao/de custo fechado e
-- PULADO sem erro e o plano dele volta a ser o do card; (d) a aba velha deixa de gravar par quebrado (pc x tamanhos): vale o pc.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._plan_tecido_gravar_bom_core(uuid,jsonb)
--     ANTES  697a00b7f2bfc6083a08c315124a7f2b   (= producao pos-61o = copia local)
--     DEPOIS 965423c2f5d834f68510e6fdd0046584
--   public._plan_tecido_aplicar_ao_modelo_core(uuid,jsonb,boolean)
--     ANTES  b054524c2bd6cb6b9c538f889a9c5ae9   (= producao pos-61o = copia local)
--     DEPOIS aa6d1139c016582b1d6a68c97a133847
--   public._plan_tecido_criar_card_core(uuid,uuid,jsonb)
--     ANTES  5814a5907981617a1b7c731941177143   (= producao pos-61o = copia local)
--     DEPOIS ff6afba7f35eb10adf35764faac8587e
--   public._e1_card_ligar_forros(uuid)
--     ANTES  7d24eb5bea1409b26673ba49bc16655f   (= o DEPOIS da 20261231140000)
--     DEPOIS 03dc4c21e20a586d4aeee609e067bad4
--   public._e1_card_vinculos_oc(uuid,uuid)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS ec04589c82b602d7a4819827d4c0f562
--   public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 01acde33252b9c3a0d8e770c2bb3ae31
--   public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 4a754af6dc312728f812c27e409d6070
--   public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 0c73eaa77e731f0d92eec26795dace48
--   dependencias (md5 COMPLETO exigido pela guarda):
--     public._e1_tamanhos_loja(uuid)   632c4eccc4624e3ab65946b70110f16e   - grade de tamanhos da loja (T1)
--     public._e1_destrinchar(integer,jsonb,text[],text)   32ee7f8c4ca0441c36a48855cfe21f1a   - a CONTA UNICA (T1), via _e1_grade_gravar
--     public._e1_atende_auto(jsonb,jsonb)   3823a1cc954f56ee862796d2054fe7fa   - forro automatico pela cor base (T1), via _e1_card_ligar_forros
--     public._e1_grade_gravar(uuid,jsonb,jsonb,text)   21dd300904ed81742bc010efbcac2e79   - a gravacao unica da grade (T2): a funcao unica a chama; a 140000 tem de estar viva
--     public._e1_t1_compactar(uuid)   9ec402b5a65a968562b5adb9524256da   - compactar do T1 (T2): NAO e chamada aqui (renumeracao pelo payload), mas e a irma que a T5 usa
--     public._e1_plano_derivar(uuid)   51421a57ad568c6a70ff696119523e92   - derivacao da copia do plano (T3): NAO e redefinida aqui (contrato da 150000)
--     public._salvar_plan_tecido_core(uuid,jsonb,integer)   36c7e23f13c63474d32177d2226b9694   - o Salvar da arvore de hoje: INTOCADO; o Salvar unico o chama (trava otimista P0409)
--     public.salvar_plan_tecido(uuid,jsonb,integer)   aa2d348e246d1f2c22a6605721a5d009   - o wrapper do Salvar de hoje: INTOCADO (aba velha segue nele)
--     public._plan_tecido_arvore_core(uuid)   b65e0e3a242ba65d7dec4dc75d5288d1   - a arvore devolvida pelo Salvar unico (ordem por slot_index; INTOCADA)
--     public._modelo_bom_snapshot(uuid,text)   dc691c6cc28e5801a65c83d4031dfb4a   - foto do BOM antes de reescrever (BLINDAGEM 1; INTOCADA)
-- ====================================================================================
-- Volta (LIFO): SITE -> supabase/rollback/20261231160000_e1_salvar_unico_down.sql (devolve os 4 textos de ANTES e DROPa as 4 novas) DEPOIS dos _down das migrations SEGUINTES da frente
-- (180000 -> 170000), ANTES do _down da 150000 e do da 140000 (que recusa enquanto _e1_card_ligar_forros nao for o texto dela). O que o Salvar unico ja gravou nos cards FICA.
-- INVERSOS ANTIGOS que passam a RECUSAR enquanto esta migration estiver viva (guarda md5 do ANTES): _plan_tecido_gravar_bom_core: 20261220120000_backsync_condicional_e_preserva_bom_down.sql; _plan_tecido_criar_card_core: 20261103175000_urg_r2_insumos_iniciais_down.sql; _e1_card_ligar_forros: 20261231140000_e1_gravar_grade_down.sql
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias no md5 COMPLETO; os 4 cores TODOS no ANTES (com as 4 novas ausentes) ou TODOS no DEPOIS (com as 4 novas no DEPOIS)
-- ======================================================================================================================================
DO $guarda$
DECLARE
  r record;
  v text;
  v_antes integer := 0;
  v_depois integer := 0;
  v_ausentes integer := 0;
  v_novas_ok integer := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_tamanhos_loja(uuid)', '632c4eccc4624e3ab65946b70110f16e'),
      ('public._e1_destrinchar(integer,jsonb,text[],text)', '32ee7f8c4ca0441c36a48855cfe21f1a'),
      ('public._e1_atende_auto(jsonb,jsonb)', '3823a1cc954f56ee862796d2054fe7fa'),
      ('public._e1_grade_gravar(uuid,jsonb,jsonb,text)', '21dd300904ed81742bc010efbcac2e79'),
      ('public._e1_t1_compactar(uuid)', '9ec402b5a65a968562b5adb9524256da'),
      ('public._e1_plano_derivar(uuid)', '51421a57ad568c6a70ff696119523e92'),
      ('public._salvar_plan_tecido_core(uuid,jsonb,integer)', '36c7e23f13c63474d32177d2226b9694'),
      ('public.salvar_plan_tecido(uuid,jsonb,integer)', 'aa2d348e246d1f2c22a6605721a5d009'),
      ('public._plan_tecido_arvore_core(uuid)', 'b65e0e3a242ba65d7dec4dc75d5288d1'),
      ('public._modelo_bom_snapshot(uuid,text)', 'dc691c6cc28e5801a65c83d4031dfb4a')
    ) AS f(sig, esperado)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.esperado THEN
      RAISE EXCEPTION 'e1b4_dep: % com texto inesperado (md5 %) - aplique a 20261231130000/140000/150000 / outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._plan_tecido_gravar_bom_core(uuid,jsonb)', '697a00b7f2bfc6083a08c315124a7f2b', '965423c2f5d834f68510e6fdd0046584'),
      ('public._plan_tecido_aplicar_ao_modelo_core(uuid,jsonb,boolean)', 'b054524c2bd6cb6b9c538f889a9c5ae9', 'aa6d1139c016582b1d6a68c97a133847'),
      ('public._plan_tecido_criar_card_core(uuid,uuid,jsonb)', '5814a5907981617a1b7c731941177143', 'ff6afba7f35eb10adf35764faac8587e'),
      ('public._e1_card_ligar_forros(uuid)', '7d24eb5bea1409b26673ba49bc16655f', '03dc4c21e20a586d4aeee609e067bad4')
    ) AS f(sig, antes, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v = r.antes THEN
      v_antes := v_antes + 1;
    ELSIF v = r.depois THEN
      v_depois := v_depois + 1;
    ELSE
      RAISE EXCEPTION 'e1b4_dep: % com texto inesperado (md5 %) - outra frente mexeu; nao sobrescrevo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_card_vinculos_oc(uuid,uuid)', 'ec04589c82b602d7a4819827d4c0f562'),
      ('public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)', '01acde33252b9c3a0d8e770c2bb3ae31'),
      ('public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)', '4a754af6dc312728f812c27e409d6070'),
      ('public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)', '0c73eaa77e731f0d92eec26795dace48')
    ) AS f(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NULL THEN
      v_ausentes := v_ausentes + 1;
    ELSIF v = r.depois THEN
      v_novas_ok := v_novas_ok + 1;
    ELSE
      RAISE EXCEPTION 'e1b4_dep: % ja existe com outro texto (md5 %) - nao sobrescrevo', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT ((v_antes = 4 AND v_ausentes = 4) OR (v_depois = 4 AND v_novas_ok = 4)) THEN
    RAISE EXCEPTION 'e1b4_dep: estado misto (cores no antes: %, no depois: %; novas ausentes: %, no depois: %) - confira antes de aplicar', v_antes, v_depois, v_ausentes, v_novas_ok
      USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) AS 4 FUNCOES NOVAS (na ordem de dependencia) + ACL
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._e1_card_vinculos_oc(_slot_id uuid, _modelo uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_ocs uuid[];
  rec record;
  v_grade_total numeric;
  v_need numeric;
BEGIN
  -- E1 T4 (R4): o trecho "PROPAGA a(s) OC(s) do plano p/ o vinculo do Dev" de _plan_tecido_aplicar_ao_modelo_core, MOVIDO para ca SEM mudar a regra (so o aplicar antigo e o Salvar unico
  -- do Plan. Tecido o chamam, via _e1_card_gravar_do_plano): so quando a vaga especifica OC (plan_tecido_slot_oc); reescreve SO as variantes que as OCs da vaga cobrem (preserva o
  -- vinculo de variante que o plano NAO cobre, ex.: forro em OC separada) e aloca por ordem de disponibilidade ate a necessidade (consumo x perda x grade x multiplicador).
  -- Roda DEPOIS da grade e da renumeracao do Tecido 1 (`ordem` ja final). A vaga tem de ser DESTE card (defesa; quem chama ja decidiu "nao travado").
  IF _slot_id IS NULL THEN
    RETURN;
  END IF;
  SELECT s.tenant_id INTO v_tenant FROM public.plan_tecido_slots s WHERE s.id = _slot_id AND s.modelo_id = _modelo;
  IF v_tenant IS NULL THEN
    RETURN;
  END IF;
  -- (segurança) so OC da MESMA loja do card: a lista vem da tabela da vaga, mas nunca confia nela para cruzar loja
  SELECT array_agg(so.oc_tecido_id) INTO v_ocs
    FROM public.plan_tecido_slot_oc so JOIN public.ocs_tecido oc ON oc.id = so.oc_tecido_id AND oc.tenant_id = v_tenant
   WHERE so.slot_id = _slot_id;
  IF v_ocs IS NULL OR array_length(v_ocs, 1) IS NULL OR array_length(v_ocs, 1) = 0 THEN
    RETURN;
  END IF;
  -- Reescreve SÓ as variantes que as OCs do plano cobrem (mesma variante existe em item de v_ocs).
  DELETE FROM public.modelo_tecido_oc_links l
   WHERE l.modelo_id = _modelo AND l.tipo IN ('tecido', 'forro')
     AND EXISTS (
       SELECT 1 FROM public.ocs_tecido_itens it
        WHERE it.oc_tecido_id = ANY (v_ocs) AND it.variante_tecido_id = l.variante_tecido_id
     );

  FOR rec IN
    SELECT mt.tipo, mt.numero, mt.consumo, mt.loss_percent, mtv.ordem, mtv.variante_tecido_id, mtv.multiplicador
      FROM public.modelo_tecidos mt
      JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
     WHERE mt.modelo_id = _modelo AND mt.tipo IN ('tecido', 'forro')
  LOOP
    v_grade_total := coalesce(
      (SELECT mg.grade_total FROM public.modelo_grades mg
        WHERE mg.modelo_id = _modelo AND mg.variante_numero = rec.ordem), 0);
    v_need := coalesce(rec.consumo, 0)
            * (1 + coalesce(rec.loss_percent, 0) / 100.0)
            * v_grade_total
            * coalesce(rec.multiplicador, 1);

    INSERT INTO public.modelo_tecido_oc_links
      (tenant_id, modelo_id, tipo, numero, ordem, variante_tecido_id, oc_tecido_item_id, quantidade_m, prioridade)
    SELECT v_tenant, _modelo, rec.tipo, rec.numero, rec.ordem, rec.variante_tecido_id, a.item_id, a.q, a.rn
      FROM (
        WITH cand AS (
          -- renumera 1..n APÓS filtrar às OCs do slot (o ord do array inteiro pularia números)
          SELECT item_id, saldo, row_number() OVER (ORDER BY ord) AS rn
            FROM (
              SELECT (e->>'oc_tecido_item_id')::uuid AS item_id,
                     greatest(0, coalesce((e->>'disponivel_m')::numeric, 0)) AS saldo,
                     ord
                FROM jsonb_array_elements(public.ocs_disponiveis_variante(rec.variante_tecido_id, _modelo))
                       WITH ORDINALITY AS t(e, ord)
               WHERE EXISTS (
                 SELECT 1 FROM public.ocs_tecido_itens it
                  WHERE it.id = (e->>'oc_tecido_item_id')::uuid AND it.oc_tecido_id = ANY (v_ocs)
               )
            ) s
        ),
        cum AS (
          SELECT item_id, saldo, rn,
                 coalesce(sum(saldo) OVER (ORDER BY rn ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS prev
            FROM cand
        )
        SELECT item_id, rn,
               round(greatest(0, least(saldo, v_need - prev))::numeric, 2) AS q
          FROM cum
          -- só itens que recebem alocação (q>0); garante ≥1 vínculo (o 1º) p/ a OC aparecer selecionada mesmo com necessidade 0.
          -- Evita vínculos q=0 excedentes (reserva fantasma).
         WHERE greatest(0, least(saldo, v_need - prev)) > 0 OR rn = 1
      ) a;
  END LOOP;
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_card_gravar_do_plano(_modelo uuid, _materiais jsonb, _proporcoes jsonb DEFAULT NULL::jsonb, _confirmar boolean DEFAULT false, _slot_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_interno boolean;
  v_arr jsonb;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  m jsonb;
  v jsonb;
  a jsonb;
  v_blocos jsonb := '[]'::jsonb;
  v_vars jsonb;
  v_tipo text;
  v_num integer;
  v_t1 boolean;
  v_vt text;
  v_visto text[];
  v_k integer;
  v_ord integer;
  v_txt text;
  v_tot numeric;
  v_soma numeric;
  v_ef numeric;
  v_grades jsonb;
  v_prev jsonb := '{}'::jsonb;
  v_comp_antes jsonb;
  v_consumo_antes jsonb;
  v_loss_antes jsonb;
  v_consumo numeric;
  v_loss numeric;
  v_t1_ids uuid[] := '{}'::uuid[];
  v_new_var integer := 0;
  v_new_t1 integer := 0;
  v_new_grade boolean := false;
  v_cur_var integer;
  v_cur_t1 integer;
  v_cur_grade boolean;
  v_de integer;
  v_des integer[] := '{}'::integer[];
  v_nov integer := 0;
  v_linhas jsonb := '[]'::jsonb;
  v_ren boolean := false;
  v_saiu boolean := false;
  v_cad uuid;
  v_corte boolean := false;
  v_cmap jsonb := '{}'::jsonb;
  v_max integer;
  r record;
  v_prop jsonb;
  v_mt uuid;
  v_res jsonb;
  v_av jsonb;
  v_avisos jsonb;
  c_off constant integer := 1000000;
BEGIN
  -- E1 T4 / desenho 5.2 + 5.3 (R2, R4, R5, R5b, R7): o CORPO UNICO que grava, no card, o que o Plan. Tecido manda. Quem chama: o Salvar unico (_salvar_plan_tecido_cards_core), o aplicar
  -- antigo (_plan_tecido_aplicar_ao_modelo_core: aba velha) e o criar card (via _plan_tecido_gravar_bom_core, que virou casca desta). `_materiais` = a lista de blocos de hoje:
  --   [{tipo, numero, artigo_id, consumo?, loss_percent?, variantes:[{variante_tecido_id, multiplicador, grade_total, grades?, complementa_variante_ids?, ordem?}]}]
  -- Quem decide "nao travado" (lancado, Explosao, custo fechado) e o CHAMADOR: aqui nada disso e conferido (o trg_aab_custo_fechado segue recusando escrita de usuario em card fechado).
  --  0) ISOLAMENTO POR LOJA antes de tudo (ver o bloco (0) abaixo): artigo e variante do payload tem de ser da loja do CARD (e a variante, do artigo do bloco ou substituta que o card ja tem).
  --  1) o payload EFETIVO e montado PRIMEIRO: so card INTERNO - cor do Tecido 1 com grade_total <= 0 SAI do BOM e da grade ("0 = x", SEM excecao, desenho 5.2) e as cores que ficam sao
  --     renumeradas 1..n na ordem do payload (o `ordem` do payload, se vier, e ignorado); `de` = o `ordem` ANTIGO da mesma variante_tecido_id (a grade e a Programada seguem a COR; cor nova
  --     recebe um `de` que nao existe, para nunca herdar a linha de outra cor que saiu). Tudo abaixo (guarda, ligacao do forro, grade) usa o payload efetivo.
  --  2) guarda "tiraria todas as cores / zeraria a grade" sem `_confirmar`: P0001 hint plan_tecido_sobrescrita (a de hoje; contagens sobre o efetivo: todas as cores a 0 dispara).
  --  3) cor DISTRIBUIDA por loja (a vaga tem distribuicao na copia do plano) mandada COM tamanhos que nao somam o total = P0001 grade_nao_fecha AQUI, antes de gravar (o 'pc_vale' nao pode
  --     engolir: quem manda nos tamanhos dessa cor e a soma das lojas). Sem `_slot_id` nao ha como saber: sem esta checagem. Linha com `grades` de cor NAO distribuida (a aba velha manda
  --     tamanhos em toda linha) cai no 'pc_vale': o pc manda e os tamanhos sao refeitos pela conta unica ("par quebrado vira pc + conta unica").
  --  4) tecido/forro do BOM como hoje (consumo/loss ausente PRESERVA o do BOM; complementa_variante_ids: chave presente = so ids de cor REAL do Tecido 1 do payload - inclusive a que saiu
  --     por "0 = x", de proposito: o forro que SO atendia a cor que saiu fica com a ligacao vazia de pc, nao cai no automatico de outra cor -, chave ausente PRESERVA a de antes);
  --     o modelo_grades NAO e mais apagado aqui (a gravacao unica _e1_grade_gravar escreve so a diferenca e preserva a Programada).
  --  5) vinculos de OC ja gravados (tecido/forro) acompanham a cor (mesmo tipo/numero/variante_tecido_id) quando o numero muda; os da cor que SAIU do bloco ("0 = x" no Tecido 1 ou cor tirada do forro) saem junto (reserva de OC de cor que o card nao usa mais).
  --  6) _e1_grade_gravar(_modelo, linhas, _proporcoes, 'pc_vale'): a proporcao vai por AQUI (ruling 26: entra no card ANTES de derivar o plano; so objeto nao vazio vale - `{}` nao limpa),
  --     as linhas sem `grades` (e as de cor nao distribuida) sao modo PC, a conta unica refaz os tamanhos so se o pc ou a proporcao mudaram. Depois _e1_card_ligar_forros, os vinculos de OC
  --     da vaga (_e1_card_vinculos_oc), tecidos_planejados (so se mudou) e a derivacao do plano de novo (R5: 2a chamada = nenhuma DML se nada mudou).
  -- Devolve {"refeitas": [...da _e1_grade_gravar...], "avisos": [...distribuicao_refeita, sem repetir...]}. R7 / ruling 32: o Tecido 1 renumerado (ou que perdeu cor) leva junto o CAD do card ainda
  -- NAO enviado ao corte, POR COR (bloco (5b): a cor que saiu perde a linha do CAD e da grade do CAD; as outras vao para o `ordem` novo, com a grade do CAD; cor so do CAD fica intocada e nao
  -- recusa); card com CAD ja enviado ao corte, ou com cq/direcionamento do CAD, + renumeracao = P0001 renumerar_bloqueado (a linha do `cad` e travada antes, depois de `modelos`).
  SELECT mo.tenant_id, mo.origem INTO v_tenant, v_origem FROM public.modelos mo WHERE mo.id = _modelo;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'grade_modelo_inexistente' USING ERRCODE = 'P0001';
  END IF;
  v_interno := coalesce(v_origem, 'interno') = 'interno';
  v_arr := CASE WHEN jsonb_typeof(_materiais) = 'array' THEN _materiais ELSE '[]'::jsonb END;

  -- (0) ISOLAMENTO POR LOJA, ANTES de qualquer escrita (a loja e a do CARD - modelos.tenant_id -, nunca a de quem chama; o servidor chama como DEFINER e os ids vem do payload):
  --   todo `artigo_id` e todo `variante_tecido_id` do payload (tecido/forro) tem de ser da loja do card - id de outra loja (ou que nao existe) = P0001 payload_invalido, e nada e gravado;
  --   a variante tem de ser do artigo do bloco; a unica excecao e a variante SUBSTITUTA que o card JA tem naquele mesmo bloco (91 variantes em 53 cards da copia sao de outro artigo
  --   que o do bloco: recusar tambem essas travaria o Salvar do card inteiro) - cor de outro artigo que NAO estava no bloco = recusada. `complementa_variante_ids` nao precisa de
  --   checagem propria: so entram ids que estao no Tecido 1 do payload (ja validado acima) - o resto e descartado, como sempre; as OCs vem de plan_tecido_slot_oc (nao do payload) e
  --   so as da loja do card (_e1_card_vinculos_oc).
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_arr) AS b(value)
     WHERE jsonb_typeof(b.value) = 'object' AND coalesce(nullif(b.value ->> 'tipo', ''), 'tecido') IN ('tecido', 'forro') AND nullif(b.value ->> 'artigo_id', '') IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.artigos ar WHERE ar.tenant_id = v_tenant AND ar.id = CASE WHEN (b.value ->> 'artigo_id') ~* v_uuid THEN (b.value ->> 'artigo_id')::uuid END)
  ) THEN
    RAISE EXCEPTION 'payload_invalido: artigo de outra loja' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_arr) AS b(value)
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(b.value -> 'variantes') = 'array' THEN b.value -> 'variantes' ELSE '[]'::jsonb END) AS x(value)
     WHERE jsonb_typeof(b.value) = 'object' AND coalesce(nullif(b.value ->> 'tipo', ''), 'tecido') IN ('tecido', 'forro') AND nullif(x.value ->> 'variante_tecido_id', '') IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido vt WHERE vt.tenant_id = v_tenant AND vt.id = CASE WHEN (x.value ->> 'variante_tecido_id') ~* v_uuid THEN (x.value ->> 'variante_tecido_id')::uuid END)
  ) THEN
    RAISE EXCEPTION 'payload_invalido: variante de outra loja' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_arr) AS b(value)
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(b.value -> 'variantes') = 'array' THEN b.value -> 'variantes' ELSE '[]'::jsonb END) AS x(value)
     WHERE jsonb_typeof(b.value) = 'object' AND coalesce(nullif(b.value ->> 'tipo', ''), 'tecido') IN ('tecido', 'forro')
       AND nullif(b.value ->> 'artigo_id', '') IS NOT NULL AND nullif(x.value ->> 'variante_tecido_id', '') IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido vt WHERE vt.id = CASE WHEN (x.value ->> 'variante_tecido_id') ~* v_uuid THEN (x.value ->> 'variante_tecido_id')::uuid END
                          AND vt.artigo_id = CASE WHEN (b.value ->> 'artigo_id') ~* v_uuid THEN (b.value ->> 'artigo_id')::uuid END)
       AND NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                        WHERE mt.modelo_id = _modelo AND mt.tipo = coalesce(nullif(b.value ->> 'tipo', ''), 'tecido') AND mt.numero = coalesce((b.value ->> 'numero')::integer, 1)
                          AND mtv.variante_tecido_id = CASE WHEN (x.value ->> 'variante_tecido_id') ~* v_uuid THEN (x.value ->> 'variante_tecido_id')::uuid END)
  ) THEN
    RAISE EXCEPTION 'payload_invalido: variante de outro artigo' USING ERRCODE = 'P0001';
  END IF;
  v_prop := CASE WHEN jsonb_typeof(_proporcoes) = 'object' AND _proporcoes <> '{}'::jsonb THEN _proporcoes END;

  -- a ordem ANTIGA de cada cor do Tecido 1 do card (por variante_tecido_id)
  SELECT coalesce(jsonb_object_agg(x.vt::text, x.ordem), '{}'::jsonb) INTO v_prev
    FROM (SELECT DISTINCT ON (mtv.variante_tecido_id) mtv.variante_tecido_id AS vt, mtv.ordem
            FROM public.modelo_tecidos mt
            JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
           WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id IS NOT NULL
           ORDER BY mtv.variante_tecido_id, mtv.ordem, mtv.id) x;

  -- (1) o payload EFETIVO
  FOR m IN SELECT e.value FROM jsonb_array_elements(v_arr) AS e(value) LOOP
    v_tipo := coalesce(nullif(m ->> 'tipo', ''), 'tecido');
    CONTINUE WHEN v_tipo NOT IN ('tecido', 'forro');
    v_num := coalesce((m ->> 'numero')::integer, 1);
    v_t1 := v_tipo = 'tecido' AND v_num = 1;
    v_vars := '[]'::jsonb;
    v_visto := '{}'::text[];
    v_k := 0;
    FOR v IN SELECT e.value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(m -> 'variantes') = 'array' THEN m -> 'variantes' ELSE '[]'::jsonb END) AS e(value) LOOP
      CONTINUE WHEN nullif(v ->> 'variante_tecido_id', '') IS NULL;
      v_vt := ((v ->> 'variante_tecido_id')::uuid)::text;
      CONTINUE WHEN v_vt = ANY (v_visto);  -- a mesma cor 2x no bloco: vale a 1a
      v_visto := v_visto || v_vt;
      IF v_t1 AND nullif(m ->> 'artigo_id', '') IS NOT NULL THEN
        v_t1_ids := v_t1_ids || v_vt::uuid;
      END IF;
      v_tot := NULL;
      v_txt := btrim(coalesce(v ->> 'grade_total', ''));
      IF v_txt <> '' THEN
        IF v_txt !~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' OR length(v_txt) > 12 THEN
          RAISE EXCEPTION 'grade_linha_invalida: grade_total (esperado numero)' USING ERRCODE = 'P0001';
        END IF;
        v_tot := round(v_txt::numeric);
      END IF;
      v_grades := CASE WHEN jsonb_typeof(v -> 'grades') = 'object' AND v -> 'grades' <> '{}'::jsonb THEN v -> 'grades' END;
      v_soma := CASE WHEN v_grades IS NULL THEN 0 ELSE coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(v_grades) AS ce), 0) END;
      v_ef := coalesce(v_tot, v_soma);
      -- "0 = x" (so card INTERNO, so Tecido 1): a cor sem peca sai do card
      IF v_t1 AND v_interno AND v_ef <= 0 THEN
        CONTINUE;
      END IF;
      v_k := v_k + 1;
      IF v_t1 AND v_interno THEN
        v_ord := v_k;
      ELSE
        v_ord := coalesce(nullif(v ->> 'ordem', '')::integer, v_k);
      END IF;
      IF v_t1 AND v_grades IS NOT NULL AND _slot_id IS NOT NULL AND v_tot IS NOT NULL AND v_tot <> v_soma
         AND EXISTS (SELECT 1 FROM public.plan_tecido_variantes pv JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id
                      WHERE pm.slot_id = _slot_id AND pm.tipo = 'tecido' AND pm.numero = 1 AND pv.variante_tecido_id = v_vt::uuid
                        AND pv.distribuicao IS NOT NULL AND pv.distribuicao <> '{}'::jsonb) THEN
        RAISE EXCEPTION 'grade_nao_fecha: v% total % soma %', v_ord, v_tot, v_soma USING ERRCODE = 'P0001';
      END IF;
      v_vars := v_vars || jsonb_build_array(jsonb_build_object(
        'vt', v_vt, 'ordem', v_ord, 'mult', coalesce((v ->> 'multiplicador')::numeric, 1),
        'tem_comp', jsonb_exists(v, 'complementa_variante_ids'), 'comp', v -> 'complementa_variante_ids',
        'tot', v_tot, 'grades', v_grades));
      v_new_var := v_new_var + 1;
      IF v_t1 THEN
        v_new_t1 := v_new_t1 + 1;
        IF v_ef > 0 THEN
          v_new_grade := true;
        END IF;
      END IF;
    END LOOP;
    v_blocos := v_blocos || jsonb_build_array(jsonb_build_object(
      'tipo', v_tipo, 'numero', v_num, 'artigo_id', nullif(m ->> 'artigo_id', ''),
      'tem_consumo', (jsonb_exists(m, 'consumo') AND (m ->> 'consumo') IS NOT NULL), 'consumo', m ->> 'consumo',
      'tem_loss', (jsonb_exists(m, 'loss_percent') AND (m ->> 'loss_percent') IS NOT NULL), 'loss', m ->> 'loss_percent',
      'vars', v_vars));
  END LOOP;

  -- (2) guarda vazio-sobre-preenchido (sobre o payload EFETIVO)
  IF NOT coalesce(_confirmar, false) THEN
    SELECT count(*), count(*) FILTER (WHERE mt.tipo = 'tecido' AND mt.numero = 1) INTO v_cur_var, v_cur_t1
      FROM public.modelo_tecido_variantes mtv
      JOIN public.modelo_tecidos mt ON mt.id = mtv.modelo_tecido_id
     WHERE mt.modelo_id = _modelo AND mt.tipo IN ('tecido', 'forro');
    v_cur_grade := EXISTS (SELECT 1 FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo AND coalesce(mg.grade_total, 0) > 0);
    IF v_cur_var > 0 AND v_new_var = 0 THEN
      RAISE EXCEPTION 'Aplicar apagaria % cor(es) já cadastrada(s) no modelo — confirme para prosseguir.', v_cur_var
        USING ERRCODE = 'P0001', HINT = 'plan_tecido_sobrescrita';
    ELSIF v_interno AND v_cur_t1 > 0 AND v_new_t1 = 0 THEN
      RAISE EXCEPTION 'Aplicar apagaria % cor(es) já cadastrada(s) no modelo — confirme para prosseguir.', v_cur_t1
        USING ERRCODE = 'P0001', HINT = 'plan_tecido_sobrescrita';
    ELSIF v_cur_grade AND NOT v_new_grade THEN
      RAISE EXCEPTION 'Aplicar zeraria a grade já preenchida do modelo — confirme para prosseguir.'
        USING ERRCODE = 'P0001', HINT = 'plan_tecido_sobrescrita';
    END IF;
  END IF;

  -- (3) R7 + ruling 32: o Tecido 1 foi RENUMERADO (cor com 0 pc que saiu, ou cor que mudou de lugar) ou perdeu cor => o CAD do card acompanha a renumeracao (5b, abaixo). So aqui, ANTES de
  -- qualquer escrita: trava a linha do `cad` (FOR NO KEY UPDATE; depois de `modelos`, que o chamador ja travou: ordem do ruling 30) e RECUSA o que nao e do Salvar - CAD ja enviado ao corte, ou com
  -- historico/direcionamento chaveado pelo numero da cor (esperado nunca: o card ja esta travado para este caminho quando e enviado a Explosao).
  IF v_interno THEN
    v_ren := EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_blocos) AS b(value), jsonb_array_elements(b.value -> 'vars') AS x(value)
       WHERE (b.value ->> 'tipo') = 'tecido' AND (b.value ->> 'numero') = '1' AND (b.value ->> 'artigo_id') IS NOT NULL
         AND (v_prev ->> (x.value ->> 'vt')) IS NOT NULL
         AND (v_prev ->> (x.value ->> 'vt'))::integer <> (x.value ->> 'ordem')::integer);
    v_saiu := EXISTS (
      SELECT 1 FROM jsonb_object_keys(v_prev) AS k(vt)
       WHERE NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(v_blocos) AS b(value), jsonb_array_elements(b.value -> 'vars') AS x(value)
          WHERE (b.value ->> 'tipo') = 'tecido' AND (b.value ->> 'numero') = '1' AND (b.value ->> 'artigo_id') IS NOT NULL AND (x.value ->> 'vt') = k.vt));
    IF v_ren OR v_saiu THEN
      SELECT c.id, coalesce(c.enviado_corte, false) INTO v_cad, v_corte FROM public.cad c WHERE c.modelo_id = _modelo ORDER BY c.id LIMIT 1 FOR NO KEY UPDATE;
      IF v_cad IS NOT NULL THEN
        IF v_corte THEN
          RAISE EXCEPTION 'renumerar_bloqueado: cad_enviado_corte' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (SELECT 1 FROM public.cq_variantes x WHERE x.controle_qualidade_id IN (SELECT q.id FROM public.controle_qualidade q WHERE q.cad_id = v_cad)) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: cq_variantes' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (SELECT 1 FROM public.cq_pos_variantes x WHERE x.controle_qualidade_id IN (SELECT q.id FROM public.controle_qualidade q WHERE q.cad_id = v_cad)) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: cq_pos_variantes' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (SELECT 1 FROM public.direcionamento x WHERE x.cad_id = v_cad) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: direcionamento' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (SELECT 1 FROM public.direcionamento_lojas x WHERE x.cad_id = v_cad) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: direcionamento_lojas' USING ERRCODE = 'P0001';
        END IF;
      END IF;
    END IF;
  END IF;

  -- (4) BOM: [BLINDAGEM 1] foto do estado anterior; guarda o casamento do forro e o consumo/perda ANTES do delete (a chave ausente do payload PRESERVA)
  PERFORM public._modelo_bom_snapshot(_modelo, 'aplicar');
  SELECT coalesce(jsonb_object_agg(mt.tipo || '|' || mt.numero || '|' || mtv.variante_tecido_id::text, to_jsonb(mtv.complementa_variante_ids)), '{}'::jsonb)
    INTO v_comp_antes
    FROM public.modelo_tecido_variantes mtv
    JOIN public.modelo_tecidos mt ON mt.id = mtv.modelo_tecido_id
   WHERE mt.modelo_id = _modelo AND mt.tipo IN ('tecido', 'forro')
     AND mtv.variante_tecido_id IS NOT NULL AND mtv.complementa_variante_ids IS NOT NULL;
  SELECT coalesce(jsonb_object_agg(mt.tipo || '|' || mt.numero, mt.consumo), '{}'::jsonb),
         coalesce(jsonb_object_agg(mt.tipo || '|' || mt.numero, mt.loss_percent), '{}'::jsonb)
    INTO v_consumo_antes, v_loss_antes
    FROM public.modelo_tecidos mt
   WHERE mt.modelo_id = _modelo AND mt.tipo IN ('tecido', 'forro');
  -- limpa só tecido/forro (entretela e demais tipos ficam intactos); a grade planejada NAO e apagada (a _e1_grade_gravar escreve so a diferenca)
  DELETE FROM public.modelo_tecido_variantes WHERE modelo_tecido_id IN (SELECT id FROM public.modelo_tecidos WHERE modelo_id = _modelo AND tipo IN ('tecido', 'forro'));
  DELETE FROM public.modelo_tecidos WHERE modelo_id = _modelo AND tipo IN ('tecido', 'forro');

  FOR m IN SELECT e.value FROM jsonb_array_elements(v_blocos) AS e(value) LOOP
    CONTINUE WHEN (m ->> 'artigo_id') IS NULL;
    v_tipo := m ->> 'tipo';
    v_num := (m ->> 'numero')::integer;
    v_t1 := v_tipo = 'tecido' AND v_num = 1;
    -- consumo/loss: valor do payload MANDA (inclusive 0 explicito); chave ausente/nula PRESERVA o anterior (ou 0 se nao havia)
    IF (m ->> 'tem_consumo')::boolean THEN
      v_consumo := coalesce((m ->> 'consumo')::numeric, 0);
    ELSE
      v_consumo := coalesce((v_consumo_antes ->> (v_tipo || '|' || v_num))::numeric, 0);
    END IF;
    IF (m ->> 'tem_loss')::boolean THEN
      v_loss := coalesce((m ->> 'loss')::numeric, 0);
    ELSE
      v_loss := coalesce((v_loss_antes ->> (v_tipo || '|' || v_num))::numeric, 0);
    END IF;
    INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent)
    VALUES (_modelo, (m ->> 'artigo_id')::uuid, v_num, v_tipo, v_consumo, v_loss)
    RETURNING id INTO v_mt;
    FOR v IN SELECT e.value FROM jsonb_array_elements(m -> 'vars') AS e(value) LOOP
      INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador, complementa_variante_ids)
      VALUES (v_mt, (v ->> 'vt')::uuid, (v ->> 'ordem')::integer, (v ->> 'mult')::numeric,
              CASE
                WHEN v_t1 THEN NULL   -- o Tecido 1 é a âncora: nunca casa
                WHEN (v ->> 'tem_comp')::boolean THEN (
                  SELECT nullif(array_agg(DISTINCT x.id), '{}'::uuid[])
                    FROM (SELECT (el.val)::uuid AS id
                            FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(v -> 'comp') = 'array' THEN v -> 'comp' ELSE '[]'::jsonb END) AS el(val)
                           WHERE el.val ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') x
                   WHERE x.id = ANY (v_t1_ids))
                ELSE (   -- chave ausente: PRESERVA o casamento anterior, so com cores do Tecido 1 do PAYLOAD (PR13) - inclusive a que saiu por "0 = x" (v_t1_ids a inclui DE PROPOSITO: o forro que so a atendia fica em 0)
                  SELECT nullif(array_agg(DISTINCT x.id), '{}'::uuid[])
                    FROM (SELECT (el.val)::uuid AS id
                            FROM jsonb_array_elements_text(v_comp_antes -> (v_tipo || '|' || v_num || '|' || (v ->> 'vt'))) AS el(val)) x
                   WHERE x.id = ANY (v_t1_ids))
              END);
      IF v_t1 THEN
        -- a linha de grade da cor: `de` = a ordem ANTIGA da MESMA cor (cor nova ou `de` repetido = numero que nao existe)
        v_de := CASE WHEN jsonb_exists(v_prev, v ->> 'vt') THEN (v_prev ->> (v ->> 'vt'))::integer END;
        IF v_de IS NULL OR v_de = ANY (v_des) THEN
          v_nov := v_nov + 1;
          v_de := c_off + v_nov;
        END IF;
        v_des := v_des || v_de;
        v_linhas := v_linhas || jsonb_build_array(
          jsonb_build_object('variante_numero', (v ->> 'ordem')::integer, 'de', v_de, 'grade_total', v -> 'tot')
          || CASE WHEN jsonb_typeof(v -> 'grades') = 'object' THEN jsonb_build_object('grades', v -> 'grades')
                  WHEN NOT v_interno THEN jsonb_build_object('grades', '{}'::jsonb)
                  ELSE '{}'::jsonb END);
      END IF;
    END LOOP;
  END LOOP;

  -- (5) vinculos de OC ja gravados acompanham a cor: o vinculo de cor que SAIU do bloco sai junto; quem mudou de numero (mesmo tipo/numero/variante) vai para o numero novo (2 fases: UNIQUE no numero)
  DELETE FROM public.modelo_tecido_oc_links l
   WHERE l.modelo_id = _modelo AND l.tipo IN ('tecido', 'forro')
     AND NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                      WHERE mt.modelo_id = _modelo AND mt.tipo = l.tipo AND mt.numero = l.numero AND mtv.variante_tecido_id = l.variante_tecido_id);
  UPDATE public.modelo_tecido_oc_links l SET ordem = l.ordem + c_off
   WHERE l.modelo_id = _modelo AND l.tipo IN ('tecido', 'forro')
     AND (SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
           WHERE mt.modelo_id = l.modelo_id AND mt.tipo = l.tipo AND mt.numero = l.numero AND mtv.variante_tecido_id = l.variante_tecido_id
           ORDER BY mtv.ordem, mtv.id LIMIT 1) IS DISTINCT FROM l.ordem
     AND (SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
           WHERE mt.modelo_id = l.modelo_id AND mt.tipo = l.tipo AND mt.numero = l.numero AND mtv.variante_tecido_id = l.variante_tecido_id
           ORDER BY mtv.ordem, mtv.id LIMIT 1) IS NOT NULL;
  UPDATE public.modelo_tecido_oc_links l
     SET ordem = (SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                   WHERE mt.modelo_id = l.modelo_id AND mt.tipo = l.tipo AND mt.numero = l.numero AND mtv.variante_tecido_id = l.variante_tecido_id
                   ORDER BY mtv.ordem, mtv.id LIMIT 1)
   WHERE l.modelo_id = _modelo AND l.tipo IN ('tecido', 'forro') AND l.ordem >= c_off;

  -- (5b) ruling 32 / R7: o CAD ainda NAO enviado ao corte acompanha a renumeracao do Tecido 1 POR COR (variante_tecido_id), nunca por numero. Sem isto o CAD guardaria os `ordem` antigos e o Enviar a
  -- Explosao (que, com CAD existente, NAO o reescreve) cortaria a cor errada. (a) a cor que SAIU do BOM neste Salvar (estava no Tecido 1 de antes e nao esta no de agora) perde a linha do CAD
  -- (cad_tecido_variantes e cad_grades); (b) a cor que esta no BOM e no CAD vai para o `ordem` novo do BOM e a linha dela em cad_grades a acompanha (2 fases: UNIQUE (cad_id, variante_numero));
  -- (c) cor so do CAD (divergencia legada: nao esta no BOM, nem saiu agora) fica INTOCADA e NAO recusa (ao contrario de _e1_t1_compactar) - so se o numero dela for um DESTINO de outra cor ela vai
  -- (variante e grade juntas) para o proximo numero livre, para nunca dar 23505. So escreve a diferenca. Valores (pecas) do CAD nao mudam: quem os regrava e o Salvar do CAD.
  IF v_cad IS NOT NULL THEN
    SELECT coalesce(jsonb_object_agg(x.ordem::text, nb.ordem), '{}'::jsonb) INTO v_cmap
      FROM public.cad_tecidos ct
      JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
      JOIN LATERAL (SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                     WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id = x.variante_tecido_id
                     ORDER BY mtv.ordem, mtv.id LIMIT 1) nb ON true
     WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1 AND x.ordem IS DISTINCT FROM nb.ordem;
    DELETE FROM public.cad_grades g
     WHERE g.cad_id = v_cad AND g.variante_numero IN (
       SELECT x.ordem FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
        WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1 AND jsonb_exists(v_prev, x.variante_tecido_id::text)
          AND NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                           WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id = x.variante_tecido_id));
    DELETE FROM public.cad_tecido_variantes x USING public.cad_tecidos ct
     WHERE x.cad_tecido_id = ct.id AND ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1 AND jsonb_exists(v_prev, x.variante_tecido_id::text)
       AND NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                        WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id = x.variante_tecido_id);
    IF v_cmap <> '{}'::jsonb THEN
      SELECT greatest(coalesce((SELECT max(g.variante_numero) FROM public.cad_grades g WHERE g.cad_id = v_cad), 0),
                      coalesce((SELECT max(x.ordem) FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
                                 WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1), 0),
                      coalesce((SELECT max(e.value::integer) FROM jsonb_each_text(v_cmap) AS e), 0)) INTO v_max;
      -- numero de cor que NAO se move (so do CAD: com ou SEM linha de grade) e que e destino de outra cor: a cor (variante + grade, se tiver) vai para o proximo numero livre
      FOR r IN
        SELECT d.n FROM (
          SELECT g.variante_numero AS n FROM public.cad_grades g WHERE g.cad_id = v_cad
          UNION
          SELECT x.ordem AS n FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1
        ) d
         WHERE NOT jsonb_exists(v_cmap, d.n::text) AND d.n IN (SELECT e.value::integer FROM jsonb_each_text(v_cmap) AS e)
         ORDER BY d.n
      LOOP
        v_max := v_max + 1;
        UPDATE public.cad_tecido_variantes x SET ordem = v_max
         WHERE x.ordem = r.n AND x.cad_tecido_id IN (SELECT ct.id FROM public.cad_tecidos ct WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1);
        UPDATE public.cad_grades SET variante_numero = v_max WHERE cad_id = v_cad AND variante_numero = r.n;
      END LOOP;
      UPDATE public.cad_grades g SET variante_numero = g.variante_numero + c_off WHERE g.cad_id = v_cad AND jsonb_exists(v_cmap, g.variante_numero::text);
      UPDATE public.cad_grades g SET variante_numero = (v_cmap ->> (g.variante_numero - c_off)::text)::integer WHERE g.cad_id = v_cad AND g.variante_numero >= c_off;
      UPDATE public.cad_tecido_variantes x
         SET ordem = (SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                       WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id = x.variante_tecido_id ORDER BY mtv.ordem, mtv.id LIMIT 1)
       WHERE x.cad_tecido_id IN (SELECT ct.id FROM public.cad_tecidos ct WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1)
         AND (SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
               WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id = x.variante_tecido_id ORDER BY mtv.ordem, mtv.id LIMIT 1) IS NOT NULL
         AND (SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
               WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id = x.variante_tecido_id ORDER BY mtv.ordem, mtv.id LIMIT 1) IS DISTINCT FROM x.ordem;
    END IF;
  END IF;

  -- (6) a grade (UMA gravacao so; a proporcao entra no card ANTES da derivacao), a ligacao do forro, os vinculos de OC da vaga, tecidos_planejados e a derivacao do plano
  v_res := public._e1_grade_gravar(_modelo, v_linhas, v_prop, 'pc_vale');
  PERFORM public._e1_card_ligar_forros(_modelo);
  PERFORM public._e1_card_vinculos_oc(_slot_id, _modelo);
  -- snapshot do Planejamento (tecidos_planejados) sempre consistente com o BOM real (so escreve se mudou)
  UPDATE public.modelos mo SET tecidos_planejados = x.arr
    FROM (SELECT coalesce(array_agg(DISTINCT mt.artigo_id), '{}'::uuid[]) AS arr
            FROM public.modelo_tecidos mt WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.artigo_id IS NOT NULL) x
   WHERE mo.id = _modelo AND mo.tecidos_planejados IS DISTINCT FROM x.arr;
  v_av := public._e1_plano_derivar(_modelo);
  v_avisos := coalesce(v_res -> 'avisos', '[]'::jsonb);
  FOR a IN SELECT e.value FROM jsonb_array_elements(coalesce(v_av, '[]'::jsonb)) AS e(value) LOOP
    IF NOT jsonb_contains(v_avisos, jsonb_build_array(a)) THEN
      v_avisos := v_avisos || jsonb_build_array(a);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('refeitas', coalesce(v_res -> 'refeitas', '[]'::jsonb), 'avisos', v_avisos);
END
$function$;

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
  v_validos uuid[] := '{}'::uuid[];
  v_mid uuid;
  v_slot uuid;
  v_motivo text;
  v_res jsonb;
  v_pulados jsonb := '[]'::jsonb;
  v_avisos jsonb := '[]'::jsonb;
  v_nome text;
  v_cor text;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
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
  --  4) a derivacao do plano de TODO card valido de `_cards` (inclusive os pulados: o plano deles volta a ser o do card);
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

  PERFORM public._salvar_plan_tecido_core(_colecao_id, _arvore, _rev_base);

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
    v_validos := v_validos || v_mid;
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

  -- a derivacao do plano de TODO card valido (os gravados ja a fizeram: 2a chamada = nenhuma DML; os pulados: o plano deles volta a ser o do card)
  FOREACH v_mid IN ARRAY v_validos LOOP
    FOR a IN SELECT x.value FROM jsonb_array_elements(coalesce(public._e1_plano_derivar(v_mid), '[]'::jsonb)) AS x(value) LOOP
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
$function$;

CREATE OR REPLACE FUNCTION public.salvar_plan_tecido_cards(_colecao_id uuid, _arvore jsonb, _rev_base integer, _cards jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.tenant_module_enabled('criacao') then
    raise exception 'Módulo criacao não habilitado para esta loja' using errcode='42501';
  end if;
  PERFORM public._exige_modulos('otb');  -- [modularidade P-253 A] Plan. Tecido faz parte do OTB
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_plan_tecido.
  PERFORM public._seg_exige_pagina('criacao_plan_tecido');
  return public._salvar_plan_tecido_cards_core(_colecao_id, _arvore, _rev_base, _cards);
end $function$;

REVOKE ALL ON FUNCTION public._e1_card_vinculos_oc(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_card_vinculos_oc(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid) TO service_role;
REVOKE ALL ON FUNCTION public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb) TO authenticated, service_role;

-- ======================================================================================================================================
-- 2) OS 4 CORES REDEFINIDOS (texto DEPOIS; assinatura, DEFINER, search_path e ACL preservados pelo CREATE OR REPLACE)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._plan_tecido_gravar_bom_core(_modelo uuid, _materiais jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- [E1 T4, R4] CASCA: o corpo ficou em _e1_card_gravar_do_plano (uma funcao so para o Salvar unico, o aplicar antigo e o criar card). Aqui = sem proporcao nova (a do card vale),
  -- COM confirmacao (o aplicar antigo ja confere a guarda 'tiraria todas as cores / zeraria a grade' ANTES de chamar; o criar card nao tem nada a perder) e sem vaga (os vinculos
  -- de OC da vaga sao do aplicar). "0 = x" e a renumeracao do Tecido 1 valem para todo card interno que passa por aqui; a grade vai pela conta unica.
  perform public._e1_card_gravar_do_plano(_modelo, _materiais, null, true, null);
end $function$;

CREATE OR REPLACE FUNCTION public._plan_tecido_aplicar_ao_modelo_core(_slot_id uuid, _materiais jsonb, _confirmar_sobrescrita boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_modelo uuid; v_tenant uuid; v_lancado boolean; v_enviado boolean;
  v_prop jsonb;  -- [E1 T4] a proporcao da vaga: entra pela funcao unica (no card ANTES de derivar o plano), nao mais por UPDATE depois do BOM
begin
  select modelo_id, tenant_id, proporcoes into v_modelo, v_tenant, v_prop from plan_tecido_slots where id = _slot_id;
  if v_tenant is null or v_tenant is distinct from public.get_user_tenant_id() then
    raise exception 'Sem permissão sobre este item.' using errcode = '42501';
  end if;
  if v_modelo is null then
    raise exception 'Este item não está ligado a um modelo. Crie o card antes de aplicar.' using errcode = 'P0001';
  end if;
  -- [E1 T4, ruling 36] serializa com o Enviar a Explosao do MESMO card (a chave do enforce_unique_fk de cad.modelo_id / enviar_modelo_para_cad / excluir_cad / aprovar M.O.) e RELE lancado/enviado_cad
  -- COM a trava da linha: sem isso o Enviar (CAD novo) podia copiar o BOM antigo para um CAD que o aplicar nao ve e depois o aplicar renumerava o card = cor errada no corte.
  perform pg_advisory_xact_lock(hashtext('cad:modelo_id:' || v_modelo::text));
  select lancado, enviado_cad into v_lancado, v_enviado from modelos where id = v_modelo for update;
  if coalesce(v_lancado, false) then
    raise exception 'Modelo já lançado — não é possível alterar o BOM.' using errcode = '42501';
  end if;
  -- [GATE bug #9] pós-explosão: o BOM já foi explodido pelo CAD → o card não pode reescrevê-lo.
  -- Ajustes seguem pelo Desenvolvimento/CAD (destravar lá). Trava server-side (o front também desabilita).
  if coalesce(v_enviado, false) then
    raise exception 'Modelo já enviado à Explosão — edição de tecido pelo card bloqueada. Ajuste pelo Desenvolvimento/CAD.' using errcode = '42501';
  end if;

  -- [E1 T4, R4] o corpo UNICO mora em _e1_card_gravar_do_plano: a guarda vazio-sobre-preenchido ([BLINDAGEM 2]: hint 'plan_tecido_sobrescrita' sem _confirmar_sobrescrita; agora sobre
  -- as cores que FICAM depois do "0 = x"), o BOM, a grade pela conta unica (o par pc x tamanhos que nao fecha - aba velha - vira pc + conta unica), a proporcao da vaga (entra
  -- no card ANTES da derivacao do plano; so objeto nao vazio vale), a propagacao das OCs da vaga para o vinculo do Dev e a derivacao da copia do plano.
  perform public._e1_card_gravar_do_plano(v_modelo, _materiais, v_prop, _confirmar_sobrescrita, _slot_id);

  return v_modelo;
end $function$;

CREATE OR REPLACE FUNCTION public._plan_tecido_criar_card_core(_tenant uuid, _colecao_id uuid, _slot jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_mid uuid; v_mes uuid; v_ano uuid; v_sub text;
  v_tt text;  -- [tamanho-em v1]
  v_prop jsonb;  -- [E1 T4] a proporcao da vaga
begin
  if (select tenant_id from colecoes where id = _colecao_id) is distinct from _tenant then
    raise exception 'Coleção de outra loja.' using errcode = '42501';
  end if;
  select mes_id, ano_id into v_mes, v_ano from colecoes where id = _colecao_id;
  v_sub := nullif(_slot->>'subcolecao_nome','');
  if v_sub is null and nullif(_slot->>'subcolecao_id','') is not null then
    select nome into v_sub from colecao_subcolecoes where id = (_slot->>'subcolecao_id')::uuid and tenant_id = _tenant;
  end if;

  -- [tamanho-em v1] "Tamanho em" do card = o da VAGA SALVA (P-119 A); sem vaga salva com valor, o do payload
  -- (validado); senão Letra.
  v_tt := nullif(_slot->>'tamanho_tipo', '');
  if v_tt is not null and v_tt not in ('letra', 'numero') then
    raise exception 'tamanho_tipo invalido: use letra ou numero' using errcode = 'P0001';
  end if;
  if nullif(_slot->>'slot_id','') is not null then
    v_tt := coalesce((select sl.tamanho_tipo from plan_tecido_slots sl
                       where sl.id = (_slot->>'slot_id')::uuid and sl.tenant_id = _tenant), v_tt);
  end if;

  -- [E1 T4] o card nasce com a PROPORCAO da vaga (desenho 5.3): a do payload, senao a da vaga salva; so objeto nao vazio vale (a conta unica da grade a le logo abaixo, no BOM)
  v_prop := case when jsonb_typeof(_slot->'proporcoes') = 'object' and _slot->'proporcoes' <> '{}'::jsonb then _slot->'proporcoes' end;
  if v_prop is null and nullif(_slot->>'slot_id','') is not null then
    select case when jsonb_typeof(sl.proporcoes) = 'object' and sl.proporcoes <> '{}'::jsonb then sl.proporcoes end into v_prop
      from plan_tecido_slots sl where sl.id = (_slot->>'slot_id')::uuid and sl.tenant_id = _tenant;
  end if;

  insert into modelos (tenant_id, nome, colecao_id, subcolecao, linha_id, categoria_principal_id,
                       mes_id, ano_id, preco_venda, custo_terceirizados_previsto, custo_simulado,
                       origem, status_planejamento, mix_id, tamanho_tipo, proporcoes)
  values (_tenant,
          coalesce(nullif(_slot->>'nome',''), nullif(_slot->>'ref',''), 'Novo modelo (Plan. Tecido)'),
          _colecao_id, v_sub,
          nullif(_slot->>'linha_id','')::uuid, nullif(_slot->>'categoria_id','')::uuid,
          v_mes, v_ano,
          nullif(_slot->>'preco_venda','')::numeric,
          coalesce(nullif(_slot->>'custo_terceirizados_previsto','')::numeric, 0),
          coalesce(_slot->'custo_simulado', '{}'::jsonb),
          'interno', 'em_planejamento',
          nullif(_slot->>'mix_id','')::uuid,   -- herda o mix reservado pela vaga (decisão 9)
          coalesce(v_tt, 'letra'),  -- [tamanho-em v1]
          coalesce(v_prop, '{}'::jsonb))  -- [E1 T4]
  returning id into v_mid;

  perform public._plan_tecido_gravar_bom_core(v_mid, _slot->'materiais');

  -- [urg R2] insumos padrao da loja (P-306 B): o card interno novo nasce com a lista da Config da Loja na secao Insumos
  -- (re-validada; nunca derruba a criacao - ver _insumos_padrao_aplicar).
  perform public._insumos_padrao_aplicar(v_mid);

  -- [G4] migra referências do slot (se houver) para o modelo recém-criado.
  update modelos set fotos_referencia = fotos_referencia || (
    select coalesce(array_agg(t.x),'{}') from jsonb_array_elements_text(coalesce(_slot->'referencia_paths','[]'::jsonb)) t(x)
  ) where id = v_mid and jsonb_array_length(coalesce(_slot->'referencia_paths','[]'::jsonb)) > 0;

  -- vincula o slot do plano ao modelo criado (persistente; some o botão "Criar card")
  if nullif(_slot->>'slot_id','') is not null then
    update plan_tecido_slots set modelo_id = v_mid, tamanho_tipo = null  -- [tamanho-em v1] com card, a vaga fica NULL
    where id = (_slot->>'slot_id')::uuid and tenant_id = _tenant;
    -- [E1 T4] a vaga agora tem o card: a copia do plano passa a ser a DERIVADA dele (a derivacao do BOM, la em cima, rodou antes de a vaga ser ligada e nao achou vaga)
    perform public._e1_plano_derivar(v_mid);
  end if;

  return v_mid;
end $function$;

CREATE OR REPLACE FUNCTION public._e1_card_ligar_forros(_modelo uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_origem text;
  v_t1 jsonb;
  v_bloco jsonb;
  v_res jsonb;
  b record;
  r record;
  v_lista uuid[];
BEGIN
  -- R5b: LIGACAO do forro/Tecido 2... no CARD. Para cada cor de bloco de tecido nr >= 2 ou forro (a ENTRETELA fica INTOCADA: ruling 28, decisao do dono P2 = A de 15/dez - o Plan. Tecido
  -- so tem tecido e forro, e a reserva da entretela segue como hoje) que ainda NAO tem `complementa_variante_ids` (NULL ou lista vazia), grava a
  -- ligacao que o "atende a" AUTOMATICO daria (mesma cor base, SO cores reais do Tecido 1; espelho de atendimentoDoBloco = _e1_atende_auto). Lista a mao
  -- (nao vazia) fica INTOCADA e reivindica as cores do T1 que escolheu ANTES do automatico; cor sem par fica NULL (Ponto 2: o plano mantem o pc dele).
  -- Escreve SO em modelo_tecido_variantes e so o que muda (IS DISTINCT FROM). So card interno. Quem chama: os 3 cores de BOM (que ja decidiram "nao
  -- travado") e a correcao; a derivacao do plano NAO a chama (R5b: modelo_tecidos/modelo_tecido_variantes tem trg_aab_custo_fechado).
  SELECT m.origem INTO v_origem FROM public.modelos m WHERE m.id = _modelo;
  IF NOT FOUND OR coalesce(v_origem, 'interno') <> 'interno' THEN
    RETURN;
  END IF;
  -- Tecido 1 do card (tipo 'tecido' nr 1), na ordem; k = id da variante de tecido (e o que a lista `complementa_variante_ids` guarda).
  SELECT coalesce(jsonb_agg(jsonb_build_object('k', mtv.variante_tecido_id::text, 'cor_id', vt.cor_id, 'cor_apelido_id', vt.cor_apelido_id)
                           ORDER BY mtv.ordem, mtv.id), '[]'::jsonb)
    INTO v_t1
    FROM public.modelo_tecidos mt
    JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
    LEFT JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
   WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id IS NOT NULL;
  IF jsonb_array_length(v_t1) = 0 THEN
    RETURN;
  END IF;
  -- cada bloco de tecido nr >= 2 e forro (E1 T4, ruling 28: a entretela NAO entra): as cores dele na ordem (k = id da LINHA, unico), com a lista a mao quando existe
  FOR b IN
    SELECT mt.id
      FROM public.modelo_tecidos mt
     WHERE mt.modelo_id = _modelo AND mt.tipo IN ('tecido', 'forro') AND NOT (mt.tipo = 'tecido' AND mt.numero = 1)
     ORDER BY mt.numero, mt.tipo, mt.id
  LOOP
    SELECT coalesce(jsonb_agg(jsonb_build_object('k', mtv.id::text, 'cor_id', vt.cor_id,
                                                 'atende', CASE WHEN coalesce(cardinality(mtv.complementa_variante_ids), 0) > 0 THEN to_jsonb(mtv.complementa_variante_ids) END)
                              ORDER BY mtv.ordem, mtv.id), '[]'::jsonb)
      INTO v_bloco
      FROM public.modelo_tecido_variantes mtv
      LEFT JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
     WHERE mtv.modelo_tecido_id = b.id;
    v_res := public._e1_atende_auto(v_t1, v_bloco);
    FOR r IN
      SELECT mtv.id, mtv.complementa_variante_ids AS atual
        FROM public.modelo_tecido_variantes mtv
       WHERE mtv.modelo_tecido_id = b.id AND coalesce(cardinality(mtv.complementa_variante_ids), 0) = 0
    LOOP
      SELECT array_agg(x.v::uuid ORDER BY x.n) INTO v_lista
        FROM jsonb_array_elements_text(coalesce(v_res -> r.id::text, '[]'::jsonb)) WITH ORDINALITY AS x(v, n);
      IF v_lista IS NOT NULL AND r.atual IS DISTINCT FROM v_lista THEN
        UPDATE public.modelo_tecido_variantes SET complementa_variante_ids = v_lista WHERE id = r.id;
      END IF;
    END LOOP;
  END LOOP;
END
$function$;

-- ======================================================================================================================================
-- 3) POS-CONDICOES: md5 DEPOIS das 8, ACL exata (ordem normalizada), atributos, privilegios de verdade, 1 assinatura de cada
-- ======================================================================================================================================
DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_card_vinculos_oc(uuid,uuid)', 'ec04589c82b602d7a4819827d4c0f562', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'void', false),
      ('public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)', '01acde33252b9c3a0d8e770c2bb3ae31', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'jsonb', false),
      ('public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)', '4a754af6dc312728f812c27e409d6070', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'jsonb', false),
      ('public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)', '0c73eaa77e731f0d92eec26795dace48', ARRAY['authenticated=X/postgres', 'postgres=X/postgres', 'service_role=X/postgres']::text[], 'jsonb', true)
    ) AS f(sig, md5esp, acl, ret, wrapper)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.md5esp THEN
      RAISE EXCEPTION 'e1b4_pos: % nao ficou no DEPOIS esperado (%)', r.sig, r.md5esp USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
       WHERE p.oid = to_regprocedure(r.sig)
         AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = r.acl
         AND p.prosecdef AND p.provolatile = 'v' AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype::regtype::text = r.ret
    ) THEN
      RAISE EXCEPTION 'e1b4_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE')
       OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE') IS DISTINCT FROM r.wrapper
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'e1b4_pos: privilegios de EXECUTE de % fora do esperado (anon nunca; authenticated so o wrapper; service_role sempre)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._plan_tecido_gravar_bom_core(uuid,jsonb)', '965423c2f5d834f68510e6fdd0046584', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]),
      ('public._plan_tecido_aplicar_ao_modelo_core(uuid,jsonb,boolean)', 'aa6d1139c016582b1d6a68c97a133847', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]),
      ('public._plan_tecido_criar_card_core(uuid,uuid,jsonb)', 'ff6afba7f35eb10adf35764faac8587e', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]),
      ('public._e1_card_ligar_forros(uuid)', '03dc4c21e20a586d4aeee609e067bad4', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[])
    ) AS f(sig, md5esp, acl)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.md5esp THEN
      RAISE EXCEPTION 'e1b4_pos: % nao ficou no DEPOIS esperado (%)', r.sig, r.md5esp USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
       WHERE p.oid = to_regprocedure(r.sig)
         AND coalesce((SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a), ARRAY[]::text[]) = r.acl
         AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']
    ) THEN
      RAISE EXCEPTION 'e1b4_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace
         AND p.proname IN ('_e1_card_vinculos_oc', '_e1_card_gravar_do_plano', '_salvar_plan_tecido_cards_core', 'salvar_plan_tecido_cards')) <> 4 THEN
    RAISE EXCEPTION 'e1b4_pos: sobrecarga inesperada de alguma das 4 funcoes novas' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
