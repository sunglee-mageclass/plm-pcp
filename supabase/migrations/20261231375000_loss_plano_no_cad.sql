-- LOSS no CAD (Deploy A2, dono 18/dez/2026, opcao A): mudar a "% Loss" no Plan. Tecido muda junto a "% Loss CAD" do card, enquanto o produto nao foi para a Explosao.
-- Por que: todo Salvar da ficha no Planejamento regrava o CAD, e o CAD preenchido devolve a perda dele ao BOM e ao plano (_salvar_cad_completo_core): a perda mudada no plano voltava ao valor antigo.
-- O QUE FAZ: 1 CREATE OR REPLACE (public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)); assinatura, retorno, ACL e atributos IGUAIS. Nenhum dado muda ao aplicar.
--   (3b)/(5c) so o bloco que o card ja tinha com a perda MUDADA nesta chamada, so CAD com consumo ou perda preenchidos e nao enviado ao corte, so card nao lancado / fora da Explosao / custo aberto: grava loss_percent_cad e custo_cad.
--             Salvar sem mexer na perda NAO toca o CAD (perdas divergentes antigas ficam). Metragem planejada, folhas e consumo do CAD ficam (sao digitados).
--   auditoria: consumo e perda mudados pelo plano viram 1 linha legivel "Editou Tecidos" (autor e hora), com os mesmos rotulos do Salvar da ficha (e a perda antiga do CAD, quando era outra).
-- GUARDA loss375 (idempotente; texto estranho = P0001, nada muda). TRAVAS: so catalogo, qualquer hora. DEPLOY: banco ANTES do site, DEPOIS da 370000. Site velho + banco novo = ok.
-- VOLTA (LIFO): SITE -> 20261231375000_loss_plano_no_cad_down -> 20261231370000_..._down. Com esta viva o 20261231176000_e1_sobra_gravar_down RECUSA (P0001 e1b8_down).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)
--     ANTES  4c5437efbfb6093d947bffeb45e6e301 (= o DEPOIS da 20261231176000_e1_sobra_gravar)
--     DEPOIS 90395f3894edba0ec222c08f6a01d009
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text := md5(pg_get_functiondef(to_regprocedure('public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)')));
BEGIN
  IF v IS DISTINCT FROM '4c5437efbfb6093d947bffeb45e6e301' AND v IS DISTINCT FROM '90395f3894edba0ec222c08f6a01d009' THEN
    RAISE EXCEPTION 'loss375: public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid) com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.loss375_antes', (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure('public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)')), true);
END
$guarda$;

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
  v_cad_loss uuid;
  v_loss_cad jsonb := '{}'::jsonb;
  v_aud jsonb;
  v_cad_antes jsonb := '{}'::jsonb;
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
  --  [E1 delta da sobra, 16/dez] a linha do Tecido 1 leva `confirma_sobra` (do payload da variante; true = confirmada nesta chamada) e, com `_slot_id`, `copia_de` = a variante do Tecido 1 da VAGA com a mesma cor
  --     (montado AQUI, no servidor, nunca vindo do payload): se a vaga tem a sobra confirmada para o mesmo total, o card herda a marca ORIGINAL (a gravacao unica valida e copia). Precedencia: confirma_sobra = true > copia_de valida.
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
        'tot', v_tot, 'grades', v_grades, 'conf', v -> 'confirma_sobra'));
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

  -- (3b) [loss no CAD, dono 18/dez] a perda (%) MUDADA aqui muda junto a "% Loss CAD" do card, enquanto ele NAO foi para a Explosao (senao o proximo Salvar da ficha devolveria a perda antiga do CAD ao BOM e ao plano).
  -- So o bloco que o card JA tinha, com a perda DIFERENTE da de antes, e so o CAD PREENCHIDO (consumo ou perda > 0: CAD vazio fica vazio). Salvar sem mexer na perda nao toca o CAD. A linha do `cad` e travada AQUI (depois de
  -- `modelos`, antes de qualquer escrita: a mesma ordem do (3)); `v_cad` (renumeracao) fica de fora de proposito. Card lancado, na Explosao ou com custo fechado nunca chega aqui pelo Salvar; a guarda repete por seguranca.
  SELECT coalesce(jsonb_object_agg(mt.tipo || '|' || mt.numero, (b.value ->> 'loss')::numeric), '{}'::jsonb) INTO v_loss_cad
    FROM public.modelo_tecidos mt
    JOIN jsonb_array_elements(v_blocos) AS b(value) ON (b.value ->> 'tipo') = mt.tipo AND (b.value ->> 'numero')::integer = mt.numero
   WHERE mt.modelo_id = _modelo AND (b.value ->> 'artigo_id') IS NOT NULL AND (b.value ->> 'tem_loss')::boolean
     AND (b.value ->> 'loss')::numeric IS NOT NULL AND (b.value ->> 'loss')::numeric IS DISTINCT FROM coalesce(mt.loss_percent, 0);
  IF v_loss_cad <> '{}'::jsonb AND EXISTS (SELECT 1 FROM public.modelos mo WHERE mo.id = _modelo AND NOT coalesce(mo.lancado, false) AND NOT coalesce(mo.enviado_cad, false) AND mo.custo_fechado_em IS NULL) THEN
    SELECT c.id INTO v_cad_loss FROM public.cad c WHERE c.modelo_id = _modelo AND NOT coalesce(c.enviado_corte, false) ORDER BY c.id LIMIT 1 FOR NO KEY UPDATE;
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
          jsonb_build_object('variante_numero', (v ->> 'ordem')::integer, 'de', v_de, 'grade_total', v -> 'tot', 'confirma_sobra', v -> 'conf')
          || CASE WHEN _slot_id IS NOT NULL AND v_interno THEN coalesce((
               SELECT jsonb_build_object('copia_de', jsonb_build_object('tabela', 'plan_tecido_variantes', 'id', pv.id))
                 FROM public.plan_tecido_variantes pv JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id
                WHERE pm.slot_id = _slot_id AND pm.tipo = 'tecido' AND pm.numero = 1 AND pv.variante_tecido_id = (v ->> 'vt')::uuid
                ORDER BY pv.ordem, pv.id LIMIT 1), '{}'::jsonb) ELSE '{}'::jsonb END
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

  -- (5c) [loss no CAD, dono 18/dez] grava a perda nova no CAD (ver 3b) e refaz o custo do tecido no CAD, como quem digita a "% Loss CAD". Metragem planejada, folhas e consumo do CAD sao digitados pela pessoa: ficam.
  IF v_cad_loss IS NOT NULL THEN
    -- perda do CAD que era DIFERENTE da do card: guarda a antiga para a Auditoria
    SELECT coalesce(jsonb_object_agg(ct.tipo || '|' || ct.numero, coalesce(ct.loss_percent_cad, 0)), '{}'::jsonb) INTO v_cad_antes
      FROM public.cad_tecidos ct
     WHERE ct.cad_id = v_cad_loss AND (ct.consumo_cad > 0 OR ct.loss_percent_cad > 0) AND jsonb_exists(v_loss_cad, ct.tipo || '|' || ct.numero)
       AND ct.loss_percent_cad IS DISTINCT FROM (v_loss_cad ->> (ct.tipo || '|' || ct.numero))::numeric
       AND coalesce(ct.loss_percent_cad, 0) IS DISTINCT FROM coalesce((v_loss_antes ->> (ct.tipo || '|' || ct.numero))::numeric, 0);
    UPDATE public.cad_tecidos ct
       SET loss_percent_cad = (v_loss_cad ->> (ct.tipo || '|' || ct.numero))::numeric,
           custo_cad = CASE WHEN ct.consumo_cad > 0 THEN public._custo_linha(public._preco_tecido_por_metro(_modelo, ct.tipo, ct.numero, ct.artigo_id), ct.consumo_cad, (v_loss_cad ->> (ct.tipo || '|' || ct.numero))::numeric) ELSE ct.custo_cad END
     WHERE ct.cad_id = v_cad_loss AND (ct.consumo_cad > 0 OR ct.loss_percent_cad > 0) AND jsonb_exists(v_loss_cad, ct.tipo || '|' || ct.numero)
       AND ct.loss_percent_cad IS DISTINCT FROM (v_loss_cad ->> (ct.tipo || '|' || ct.numero))::numeric;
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
  -- [loss no CAD, dono 18/dez] auditoria legivel (quem/quando) do consumo e da perda mudados pelo Plan. Tecido, com os mesmos rotulos do Salvar da ficha; so bloco que o card ja tinha. Nunca derruba o Salvar.
  BEGIN
    SELECT jsonb_object_agg(l.kk, l.vv) INTO v_aud FROM (
      SELECT (CASE mt.tipo WHEN 'tecido' THEN 'Tecido ' ELSE 'Forro ' END) || mt.numero || ' · ' || c.rot AS kk, jsonb_build_object('de', c.de, 'para', c.para) AS vv
        FROM public.modelo_tecidos mt
        CROSS JOIN LATERAL (VALUES
          ('consumo', (v_consumo_antes ->> (mt.tipo || '|' || mt.numero))::numeric, mt.consumo),
          ('perda (%)', (v_loss_antes ->> (mt.tipo || '|' || mt.numero))::numeric, mt.loss_percent),
          ('perda no CAD (%)', (v_cad_antes ->> (mt.tipo || '|' || mt.numero))::numeric, CASE WHEN jsonb_exists(v_cad_antes, mt.tipo || '|' || mt.numero) THEN (v_loss_cad ->> (mt.tipo || '|' || mt.numero))::numeric END)) AS c(rot, de, para)
       WHERE mt.modelo_id = _modelo AND mt.tipo IN ('tecido', 'forro') AND jsonb_exists(v_consumo_antes, mt.tipo || '|' || mt.numero)
         AND coalesce(c.de, 0) IS DISTINCT FROM coalesce(c.para, 0)) l;
    PERFORM public._audit_evento_secao(_modelo, v_tenant, 'Tecidos', 'modelo_tecidos', v_aud);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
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

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)'))) IS DISTINCT FROM '90395f3894edba0ec222c08f6a01d009' THEN
    RAISE EXCEPTION 'loss375_pos: a funcao nao ficou no texto esperado (90395f3894edba0ec222c08f6a01d009)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure('public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)')) IS DISTINCT FROM current_setting('app.loss375_antes', true) THEN
    RAISE EXCEPTION 'loss375_pos: ACL/atributos mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_e1_card_gravar_do_plano') <> 1 THEN
    RAISE EXCEPTION 'loss375_pos: sobrecarga inesperada' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
