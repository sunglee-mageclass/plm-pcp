-- E1 - grade unica do card, T3 (BANCO): a COPIA DO PLANO DERIVADA do card (desenho 5.4; R5, R5b, R5c, R6) + a redistribuicao por loja P1 = A (desenho 9).
-- Desenho: docs/superpowers/specs/2026-12-15-e1-grade-unica-design.md (5.2, 5.4, 9) - plano: docs/superpowers/plans/2026-12-15-e1-grade-unica.md (T3).
-- GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b3.py (+ gen_b3_funcs.py): nunca editar a mao.
--
-- O QUE MUDA (1 funcao NOVA + 1 CREATE OR REPLACE; nenhum dado, tabela, gatilho, policy ou coluna):
--   NOVA   public._e1_dist_refazer(_dist jsonb, _total integer, _proporcoes jsonb, _tamanhos text[], _tamanho_tipo text) RETURNS jsonb   (IMMUTABLE INVOKER; REVOKE de PUBLIC,
--          anon e authenticated + GRANT service_role). P1 = A: o total novo da cor e repartido entre as lojas na proporcao das pecas ATUAIS de cada uma (maior resto, a mesma
--          _split_maior_resto); cada loja vira {base: floor(pc / soma dos pesos), pc, grades: conta unica (so as celulas > 0), manuais: []}; a celula a mao se perde e a loja com 0 some.
--   REDEF. public._e1_plano_derivar(_modelo uuid) RETURNS jsonb   (era o STUB da T2: RETURN '[]'). A derivacao da COPIA do plano (plan_tecido_materiais/_variantes e
--          plan_tecido_slots.proporcoes) de cada vaga do card, SO card interno (revenda/importado = '[]'), escrevendo SO na copia do plano (R5b: nenhuma tabela do card; o card
--          com custo fechado deriva sem 42501): blocos tecido/forro do card (a ENTRETELA fica FORA - ruling 24, decisao do dono P2 = A: a entretela nao e do Plan. Tecido; 1 constante no corpo; o que o plano ja tem de outro tipo nunca e
--          apagado); cores na ordem do card; Tecido 1 = pc/tamanhos do card, distribuicao mantida e refeita (P1)
--          quando nao fecha; forro/Tecido 2 = soma das cores do T1 que atende (ligacao = complementa_variante_ids do card; `atende` do plano = espelho de atendeDoBom; a cor so
--          PLANEJADA, sem variante real, nunca entra no atendimento - ruling 27);
--          sem ligacao = o pc do plano e mantido (Ponto 2; a reserva - _estoque_tecido_core, intocada - segue com a ligacao por posicao dela); o que SO o plano tem fica (oculta,
--          cor planejada sem variante real, cor com 0 pc "nao usada") salvo a cor de artigo que saiu do bloco; a vaga so e reescrita se o desejado DIFERE do gravado (vaga igual =
--          nenhuma DML); plan_tecido_slots.proporcoes := modelos.proporcoes. TRAVA e bump (ruling 23, R5c): detecta SEM trava; so se ha o que escrever trava a `colecoes` do plano
--          (FOR UPDATE, como o Salvar do Plan. Tecido) UMA vez por plano, RELE o card e a vaga, RECALCULA e so entao faz o 1 UPDATE plan_tecido SET updated_at e escreve (ordem colecoes ->
--          plan_tecido -> vaga, a do Salvar do Plan. Tecido e - desde a 140000, ruling 29 - a do replicar do Plan. Tecido: nenhum escritor toca plan_tecido ANTES de travar a colecao, pois o
--          gatilho trg_colab_bump faz UPDATE colecoes depois de cada escrita em plan_tecido; e sem apagar o que ele acabou de gravar). Sem mudanca = sem trava e sem bump. Vagas de
--          planos diferentes do mesmo card: na ordem fixa colecao_id, slot_index, id (a ordem em que as colecoes sao travadas e a mesma em qualquer chamada).
--          Devolve [{tipo:'distribuicao_refeita', modelo_id, nome, variante_tecido_id, cor}] (a _e1_grade_gravar junta isto a `avisos`).
--   Quem chama: _e1_grade_gravar (no fim) e os 3 cores de BOM (_salvar_modelo_bom_core, _salvar_cad_completo_core e, na T4, a gravacao do Plan. Tecido). Nenhum core e redefinido aqui.
--   Quem LE a copia do plano (intocados; passam a ler o numero do card): _plan_tecido_nec_variante_core, _plan_tecido_fazer_pedido_core, _plan_tecido_previa_pedido_core,
--   _direcionamento_plano_modelo_core, _plan_tecido_arvore_core.
--
-- DEPLOY: banco ANTES do site. Ordem do kit: 130000 -> 140000 -> 150000 -> 160000 -> SITE. Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de
-- BEGIN...ROLLBACK (o COMMIT vaza).
-- CORPOS VALIDADOS: sem `SET LOCAL check_function_bodies = off` (a nova e criada ANTES da derivacao que a chama; erro de sintaxe plpgsql aborta a ida).
-- TRAVAS: SO catalogo (1 CREATE FUNCTION + 1 CREATE OR REPLACE + ACL). Nenhuma trava de tabela de public, nada em auth/storage/realtime. lock_timeout 1500ms: 55P03 ou 40P01 =
-- nada mudou, rodar de novo. Qualquer hora. (EM USO a derivacao trava a linha da colecao e escreve em plan_tecido_* so quando a copia do plano muda, e sobe o rev da colecao 1x por transacao.)
-- Idempotente: a guarda aceita a derivacao no ANTES (o stub) com a nova AUSENTE (1a vez) ou as 2 no DEPOIS (reaplicacao); qualquer outro estado = P0001 e1b3_dep e nada muda.
-- EFEITOS PARA O DONO: (a) depois de qualquer gravacao da grade/BOM de um card interno que esta numa vaga do Plan. Tecido, a copia do plano dessa vaga passa a ser igual ao
-- card (blocos, cores, pc e tamanhos; forro = soma das cores que atende) e as telas abertas daquela colecao recebem o aviso de "outra pessoa salvou"; (b) a distribuicao por loja
-- de uma cor cujo total/tamanhos o Planejamento mudou e refeita (aviso distribuicao_refeita); (c) a 1a gravacao de cada card reescreve a copia do plano dele (ordem dos blocos,
-- cor_id das cores reais, consumo do CAD) - a "correcao unica" da lista aprovada (T5) cobre os cards que nao forem salvos antes; (d) um salvar de card que MUDA a copia do plano espera
-- (ms) um Salvar do Plan. Tecido em andamento na mesma colecao (trava da linha da colecao) e passa depois dele; (e) a entretela NAO e levada ao plano (decisao do dono P2 = A: o Plan. Tecido so tem tecido e forro; a entretela que o plano ja tenha nao e tocada).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._e1_plano_derivar(uuid)
--     ANTES  876cc3bbc12acc51424be2c70e4169ea   (= o STUB da T2, 20261231140000)
--     DEPOIS 51421a57ad568c6a70ff696119523e92
--   public._e1_dist_refazer(jsonb,integer,jsonb,text[],text)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 1febf8f90b3632f683bd3f660a69b8dc
--   dependencias (md5 COMPLETO exigido pela guarda):
--     public._e1_tamanhos_loja(uuid)   632c4eccc4624e3ab65946b70110f16e   - grade de tamanhos da loja (T1)
--     public._e1_pesos(jsonb,text[],text)   6327b8144f1a61de94f9e86812582490   - pesos por tamanho da conta unica (T1) - a soma dos pesos da base da loja
--     public._e1_destrinchar(integer,jsonb,text[],text)   32ee7f8c4ca0441c36a48855cfe21f1a   - a CONTA UNICA (T1) - tamanhos de cada loja
--     public._e1_atende_auto(jsonb,jsonb)   3823a1cc954f56ee862796d2054fe7fa   - forro automatico pela cor base (T1; espelho de atendimentoDoBloco)
--     public._split_maior_resto(integer,jsonb)   29e39014e3c099a2235452c9b8051524   - maior resto (nao muda): reparte o total novo entre as lojas
--     public._e1_grade_gravar(uuid,jsonb,jsonb,text)   21dd300904ed81742bc010efbcac2e79   - a gravacao unica da T2 (quem chama a derivacao); a 140000 tem de estar viva
--     public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)   8d000c08a05e8b90ba8c4f8bfcd423ab   - replicar do Plan. Tecido DEPOIS da 140000 (ruling 29): trava `colecoes` SEMPRE antes de tocar plan_tecido (mesma ordem da derivacao; sem isso = deadlock 40P01)
-- ====================================================================================
-- Volta (LIFO): SITE -> supabase/rollback/20261231150000_e1_derivar_plano_down.sql (devolve o STUB da T2 e DROPa a _e1_dist_refazer) DEPOIS dos _down das migrations SEGUINTES da
-- frente (180000 -> 170000 -> 160000), ANTES do _down da 140000 (que RECUSA enquanto a _e1_plano_derivar nao for o stub). O que a derivacao ja escreveu na copia do plano FICA.
-- INVERSOS ANTIGOS que passam a RECUSAR enquanto esta migration estiver viva (guarda md5 do ANTES): 20261231140000_e1_gravar_grade_down.sql
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias no md5 COMPLETO; a derivacao no ANTES (stub) com a nova ausente, ou as 2 no DEPOIS
-- ======================================================================================================================================
DO $guarda$
DECLARE
  r record;
  v text;
  v_der text := md5(pg_get_functiondef(to_regprocedure('public._e1_plano_derivar(uuid)')));
  v_ref text := md5(pg_get_functiondef(to_regprocedure('public._e1_dist_refazer(jsonb,integer,jsonb,text[],text)')));
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_tamanhos_loja(uuid)', '632c4eccc4624e3ab65946b70110f16e'),
      ('public._e1_pesos(jsonb,text[],text)', '6327b8144f1a61de94f9e86812582490'),
      ('public._e1_destrinchar(integer,jsonb,text[],text)', '32ee7f8c4ca0441c36a48855cfe21f1a'),
      ('public._e1_atende_auto(jsonb,jsonb)', '3823a1cc954f56ee862796d2054fe7fa'),
      ('public._split_maior_resto(integer,jsonb)', '29e39014e3c099a2235452c9b8051524'),
      ('public._e1_grade_gravar(uuid,jsonb,jsonb,text)', '21dd300904ed81742bc010efbcac2e79'),
      ('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)', '8d000c08a05e8b90ba8c4f8bfcd423ab')
    ) AS f(sig, esperado)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.esperado THEN
      RAISE EXCEPTION 'e1b3_dep: % com texto inesperado (md5 %) - aplique a 20261231130000/140000 / outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT (coalesce(v_der = '876cc3bbc12acc51424be2c70e4169ea' AND v_ref IS NULL, false) OR coalesce(v_der = '51421a57ad568c6a70ff696119523e92' AND v_ref = '1febf8f90b3632f683bd3f660a69b8dc', false)) THEN
    RAISE EXCEPTION 'e1b3_dep: estado inesperado (_e1_plano_derivar md5 %, _e1_dist_refazer md5 %) - so o stub da T2 com a nova ausente, ou as 2 no DEPOIS; nao sobrescrevo', coalesce(v_der, 'ausente'), coalesce(v_ref, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) A FUNCAO NOVA (antes da derivacao que a chama) + ACL (REVOKE dos 3 + GRANT service_role)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._e1_dist_refazer(_dist jsonb, _total integer, _proporcoes jsonb, _tamanhos text[], _tamanho_tipo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pcs jsonb := '{}'::jsonb;
  v_split jsonb;
  v_soma numeric := 0;
  v_out jsonb := '{}'::jsonb;
  v_pc integer;
  v_g jsonb;
  r record;
BEGIN
  -- P1 = A (dono, 15/dez): refaz a DISTRIBUICAO POR LOJA de UMA cor do Tecido 1 quando o Planejamento muda o total ou os tamanhos da cor.
  --   _dist = {"<loja>": {base, grades, manuais, pc?}} (a gravada); _total = o pc novo da cor (o do card).
  -- (1) pc ATUAL de cada loja = soma das celulas `grades` (inteiro >= 0; so as celulas resolvidas contam, `ocultas` ficam de fora); (2) o total novo e repartido
  -- entre as lojas na PROPORCAO desses pcs pelo metodo do maior resto (_split_maior_resto: fracao desc, depois chave asc), entao a soma das lojas = _total;
  -- (3) cada loja vira {base: floor(pc / soma dos pesos), pc, grades: conta unica (_e1_destrinchar) so com as celulas > 0, manuais: []}: a celula corrigida a mao
  -- da cor NAO sobrevive (P1 A) e a loja com pc 0 SOME. Total <= 0 ou nenhuma loja com peca = {} (distribuicao vazia: o pc continua o do card).
  -- `soma dos pesos` = soma de _e1_pesos (a MESMA da conta unica; com "sem proporcao" cada tamanho do lado pesa 1). Funcao pura; so le o que recebe.
  IF jsonb_typeof(_dist) IS DISTINCT FROM 'object' OR coalesce(_total, 0) <= 0 THEN
    RETURN '{}'::jsonb;
  END IF;
  FOR r IN SELECT d.key, d.value FROM jsonb_each(_dist) AS d LOOP
    v_pc := 0;
    IF jsonb_typeof(r.value) = 'object' AND jsonb_typeof(r.value -> 'grades') = 'object' THEN
      SELECT coalesce(sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END), 0)::integer
        INTO v_pc
        FROM jsonb_each(r.value -> 'grades') AS ce;
    END IF;
    IF v_pc > 0 THEN
      v_pcs := v_pcs || jsonb_build_object(r.key, v_pc);
    END IF;
  END LOOP;
  IF v_pcs = '{}'::jsonb THEN
    RETURN '{}'::jsonb;
  END IF;
  v_split := public._split_maior_resto(_total, v_pcs);
  SELECT coalesce(sum(p.value::numeric), 0) INTO v_soma FROM jsonb_each_text(public._e1_pesos(_proporcoes, _tamanhos, _tamanho_tipo)) AS p;
  FOR r IN SELECT s.key, s.value::integer AS pc FROM jsonb_each_text(v_split) AS s WHERE s.value::integer > 0 ORDER BY s.key LOOP
    SELECT coalesce(jsonb_object_agg(g.key, g.value::integer), '{}'::jsonb)
      INTO v_g
      FROM jsonb_each_text(public._e1_destrinchar(r.pc, _proporcoes, _tamanhos, _tamanho_tipo)) AS g
     WHERE g.value::integer > 0;
    v_out := v_out || jsonb_build_object(r.key, jsonb_build_object(
      'base', CASE WHEN v_soma > 0 THEN floor(r.pc / v_soma)::integer ELSE 0 END,
      'pc', r.pc,
      'grades', v_g,
      'manuais', '[]'::jsonb));
  END LOOP;
  RETURN v_out;
END
$function$;

REVOKE ALL ON FUNCTION public._e1_dist_refazer(jsonb,integer,jsonb,text[],text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_dist_refazer(jsonb,integer,jsonb,text[],text) TO service_role;

-- ======================================================================================================================================
-- 2) A DERIVACAO (substitui o stub da T2; assinatura, DEFINER, search_path e ACL preservados pelo CREATE OR REPLACE)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._e1_plano_derivar(_modelo uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_nome text;
  v_prop jsonb;
  v_tipo text;
  v_tams text[];
  v_cad uuid;
  v_blocos jsonb;
  v_grades jsonb;
  v_nb integer;
  v_avisos jsonb := '[]'::jsonb;
  v_av jsonb;
  v_travados uuid[] := '{}'::uuid[];
  v_bumped uuid[] := '{}'::uuid[];
  v_tent integer;
  v_sl_prop jsonb;
  -- ruling 24 (decisao do dono P2 = A: a entretela e do card, nao do Plan. Tecido): os tipos de bloco que a derivacao cuida. A entretela (e qualquer outro tipo) fica FORA: a tela do Plan. Tecido so monta tecido/forro e o proximo Salvar dela
  -- apagaria o que a derivacao escrevesse. Incluir de novo = trocar SO este array (a ordem dos blocos e o `CASE` do ORDER BY dos blocos ja preve a entretela).
  v_tipos_derivados constant text[] := ARRAY['tecido', 'forro'];
  sl record;
  v_cur jsonb;
  v_cur_cmp jsonb;
  v_npm integer;
  v_des jsonb;
  v_des_m jsonb[];
  v_bm integer[];
  v_pm_usado boolean[];
  v_t1ext jsonb;
  v_mudou boolean;
  v_prop_dif boolean;
  v_pass integer;
  i integer;
  j integer;
  k integer;
  n integer;
  m integer;
  b jsonb;
  pm jsonb;
  cv jsonb;
  pv jsonb;
  v_cvs jsonb;
  v_pvs jsonb;
  ncv integer;
  npv integer;
  v_vm integer[];
  v_pu boolean[];
  v_dv jsonb;
  v_is_t1 boolean;
  v_gr jsonb;
  v_g jsonb;
  v_t integer;
  v_dist jsonb;
  v_nd jsonb;
  v_dg jsonb;
  v_dt numeric;
  v_cg jsonb;
  v_label text;
  v_cor jsonb;
  v_aviso jsonb;
  v_cons numeric;
  v_numero integer;
  v_key text;
  v_cnt_c integer;
  v_cnt_p integer;
  v_bp jsonb;
  v_bf jsonb;
  v_auto jsonb;
  v_eff jsonb;
  v_ids jsonb;
  v_atende jsonb;
  v_lista jsonb;
  v_ok boolean;
  v_fora boolean;
  v_zero boolean;
  v_ord integer;
  v_mid uuid;
BEGIN
  -- E1 T3 / desenho 5.4 + R5/R5b/R5c/R6: a COPIA DO PLANO (plan_tecido_materiais/_variantes + plan_tecido_slots.proporcoes) das vagas deste card e DERIVADA do card, no servidor,
  -- depois de qualquer gravacao da grade/BOM (a chamam _e1_grade_gravar e os 3 cores de BOM). Escreve SO na copia do plano (R5b: nenhuma tabela do card - modelo_tecidos/
  -- modelo_tecido_variantes tem trg_aab_custo_fechado); le a ligacao do forro/T2 que o card TEM (complementa_variante_ids); so card INTERNO (revenda/importado = {}).
  -- Para cada vaga (plan_tecido_slots.modelo_id = o card) monta o estado DESEJADO e so reescreve a vaga se ele DIFERE do gravado (vaga ja igual = nenhuma DML, R6):
  --  * blocos = os do card de tipo tecido/forro (v_tipos_derivados; a entretela NAO entra e o que o plano ja tem de outro tipo nunca e apagado - ruling 24), ordem (tipo, numero); material casado com o do plano por (tipo, artigo) - o plano e RENUMERADO pelo BOM; material so-do-plano
  --    SEM artigo fica (com artigo e sem bloco no card cai). consumo = CAD (>0) senao BOM; 0 = o do plano; perda = a do card.
  --  * cores = as do card na ordem do card (ordem 1..n); Tecido 1: pc/tamanhos = os do card (modelo_grades por `ordem`), a distribuicao por loja da MESMA variante e mantida e e REFEITA (P1 = A,
  --    _e1_dist_refazer) quando o total ou os tamanhos do card nao fecham com ela (aviso distribuicao_refeita); a marca "oculta" sai (o card manda).
  --  * forro/Tecido 2: ligacao = complementa_variante_ids do card; `atende` do plano = espelho de atendeDoBom (lista so quando difere do automatico); pc = soma das cores do T1
  --    que ela atende (a regra da tela: lista a mao primeiro, automatico pela cor base depois, cada cor do T1 servida por 1); sem ligacao = o pc do plano e mantido (Ponto 2).
  --  * depois das do card ficam as so-do-plano do MESMO artigo: oculta, cor planejada (sem variante real) e cor com 0 pc ("nao usada"); a cor so-do-plano de artigo que SAIU do bloco cai;
  --    a "nao usada" REAL do T1 continua entre as cores que o forro atende (forro que so atendia a cor passa a 0); a cor so PLANEJADA (sem variante real) nunca entra no atendimento.
  --  * plan_tecido_slots.proporcoes := modelos.proporcoes. TRAVA e bump (ruling 23, R5c): detecta o que mudaria SEM trava; so se houver o que escrever trava a `colecoes` do plano (FOR UPDATE,
  --    o MESMO modo e a MESMA ordem do Salvar do Plan. Tecido: colecoes -> plan_tecido -> vaga) UMA vez por plano, RELE o card e a vaga e RECALCULA (quem segurava a trava ja commitou: escrever em
  --    cima da leitura velha apagaria o que ele gravou) e so entao faz o `UPDATE plan_tecido SET updated_at` (1 por plano) e escreve. Sem mudanca = sem trava e sem bump.
  --    Devolve [{tipo:'distribuicao_refeita', modelo_id, nome, variante_tecido_id, cor}].
  SELECT m.tenant_id, m.origem, m.nome, coalesce(m.proporcoes, '{}'::jsonb), m.tamanho_tipo
    INTO v_tenant, v_origem, v_nome, v_prop, v_tipo
    FROM public.modelos m WHERE m.id = _modelo;
  IF NOT FOUND OR coalesce(v_origem, 'interno') <> 'interno' THEN
    RETURN '[]'::jsonb;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.plan_tecido_slots s WHERE s.modelo_id = _modelo) THEN
    RETURN '[]'::jsonb;
  END IF;
  v_tams := public._e1_tamanhos_loja(v_tenant);

  FOR sl IN
    SELECT s.id AS slot_id, p.id AS plan_id, p.colecao_id
      FROM public.plan_tecido_slots s
      JOIN public.plan_tecido_linhas l ON l.id = s.linha_ref_id
      JOIN public.plan_tecido_subcolecoes ps ON ps.id = l.sub_id
      JOIN public.plan_tecido p ON p.id = ps.plan_id
     WHERE s.modelo_id = _modelo AND p.tenant_id = v_tenant
     ORDER BY p.colecao_id, s.slot_index, s.id
  LOOP
    -- Ate 2 tentativas por vaga: a 1a SO LE e detecta (sem trava); se ha o que escrever e a `colecoes` do plano ainda nao esta travada, trava e volta a 2a, que RELE tudo (o card, a
    -- vaga e a copia do plano) e RECALCULA com a trava. Plano ja travado por esta chamada (2a vaga do mesmo plano) escreve direto.
    FOR v_tent IN 1..2 LOOP
      v_av := '[]'::jsonb;
      SELECT coalesce(m.proporcoes, '{}'::jsonb), m.tamanho_tipo, m.nome INTO v_prop, v_tipo, v_nome FROM public.modelos m WHERE m.id = _modelo;
      EXIT WHEN NOT FOUND;
      SELECT s.proporcoes INTO v_sl_prop FROM public.plan_tecido_slots s WHERE s.id = sl.slot_id AND s.modelo_id = _modelo;
      EXIT WHEN NOT FOUND;
      SELECT c.id INTO v_cad FROM public.cad c WHERE c.modelo_id = _modelo LIMIT 1;

      -- blocos do card (ordem tipo, numero; 1 por (tipo, numero)) com as cores (ordem, 1 por variante) e o consumo efetivo (CAD > 0 senao BOM)
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'tipo', b.tipo, 'numero', b.numero, 'artigo_id', b.artigo_id,
               'consumo', coalesce((SELECT max(cc.consumo_cad) FILTER (WHERE cc.consumo_cad > 0) FROM public.cad_tecidos cc WHERE cc.cad_id = v_cad AND cc.tipo = b.tipo AND cc.numero = b.numero), b.consumo, 0),
               'loss', coalesce(b.loss_percent, 0),
               'vars', coalesce((
                 SELECT jsonb_agg(jsonb_build_object('row', x.id, 'vt', x.vt, 'ordem', x.ordem, 'mult', x.mult, 'comp', x.comp, 'cor_id', x.cor_id, 'ap', x.ap, 'art', x.art) ORDER BY x.ordem, x.id)
                   FROM (SELECT DISTINCT ON (mtv.variante_tecido_id) mtv.id, mtv.variante_tecido_id AS vt, mtv.ordem, mtv.multiplicador AS mult, to_jsonb(mtv.complementa_variante_ids) AS comp,
                                vt.cor_id, vt.cor_apelido_id AS ap, vt.artigo_id AS art
                           FROM public.modelo_tecido_variantes mtv
                           JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
                          WHERE mtv.modelo_tecido_id = b.id
                          ORDER BY mtv.variante_tecido_id, mtv.ordem, mtv.id) x), '[]'::jsonb))
             ORDER BY CASE b.tipo WHEN 'tecido' THEN 0 WHEN 'forro' THEN 1 WHEN 'entretela' THEN 2 ELSE 3 END, b.tipo, b.numero), '[]'::jsonb)
        INTO v_blocos
        FROM (SELECT DISTINCT ON (mt.tipo, mt.numero) mt.id, mt.tipo::text AS tipo, mt.numero, mt.artigo_id, mt.consumo, mt.loss_percent
                FROM public.modelo_tecidos mt WHERE mt.modelo_id = _modelo AND mt.tipo = ANY (v_tipos_derivados)
               ORDER BY mt.tipo, mt.numero, mt.created_at NULLS LAST, mt.id) b;
      v_nb := jsonb_array_length(v_blocos);

      -- grade do card por `variante_numero` (= `ordem` da cor no Tecido 1): {"<n>": {g, t}}
      SELECT coalesce(jsonb_object_agg(x.vn::text, jsonb_build_object('g', x.g, 't', x.t)), '{}'::jsonb)
        INTO v_grades
        FROM (SELECT DISTINCT ON (mg.variante_numero) mg.variante_numero AS vn,
                     CASE WHEN jsonb_typeof(mg.grades) = 'object' THEN mg.grades ELSE '{}'::jsonb END AS g,
                     coalesce(mg.grade_total, (SELECT coalesce(sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END), 0)::integer
                                              FROM jsonb_each(CASE WHEN jsonb_typeof(mg.grades) = 'object' THEN mg.grades ELSE '{}'::jsonb END) AS ce)) AS t
                FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo AND mg.variante_numero IS NOT NULL
               ORDER BY mg.variante_numero, mg.created_at NULLS LAST, mg.id) x;


      -- (1) o plano de HOJE desta vaga: materiais (com id) e cores
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', pm2.id, 'tipo', pm2.tipo, 'numero', pm2.numero, 'artigo_id', pm2.artigo_id, 'consumo', pm2.consumo, 'loss', pm2.loss_percent, 'ordem', pm2.ordem,
               'vars', coalesce((SELECT jsonb_agg(jsonb_build_object('vt', pv2.variante_tecido_id, 'cor_id', pv2.cor_id, 'ap', pv2.cor_apelido_id, 'ordem', pv2.ordem, 'mult', pv2.multiplicador,
                                                                     'g', pv2.grades, 't', pv2.grade_total, 'dist', pv2.distribuicao, 'atende', pv2.atende, 'oculta', pv2.oculta) ORDER BY pv2.ordem, pv2.id)
                                   FROM public.plan_tecido_variantes pv2 WHERE pv2.material_id = pm2.id), '[]'::jsonb))
             ORDER BY pm2.ordem, pm2.tipo, pm2.numero, pm2.id), '[]'::jsonb)
        INTO v_cur
        FROM public.plan_tecido_materiais pm2 WHERE pm2.slot_id = sl.slot_id AND pm2.tipo = ANY (v_tipos_derivados);
      v_npm := jsonb_array_length(v_cur);
      SELECT coalesce(jsonb_agg(e.e - 'id' ORDER BY e.n), '[]'::jsonb) INTO v_cur_cmp FROM jsonb_array_elements(v_cur) WITH ORDINALITY AS e(e, n);

      -- (2) casamento bloco do card -> material do plano: (tipo, artigo, numero) igual; depois (tipo, artigo); depois o rascunho sem artigo de mesmo (tipo, numero)
      v_bm := array_fill(0, ARRAY[greatest(v_nb, 1)]);
      v_pm_usado := array_fill(false, ARRAY[greatest(v_npm, 1)]);
      FOR v_pass IN 1..3 LOOP
        FOR i IN 1..v_nb LOOP
          CONTINUE WHEN v_bm[i] <> 0;
          b := v_blocos -> (i - 1);
          FOR j IN 1..v_npm LOOP
            CONTINUE WHEN v_pm_usado[j];
            pm := v_cur -> (j - 1);
            CONTINUE WHEN (pm ->> 'tipo') IS DISTINCT FROM (b ->> 'tipo');
            IF v_pass = 1 AND (pm ->> 'artigo_id') IS NOT DISTINCT FROM (b ->> 'artigo_id') AND (pm ->> 'numero') = (b ->> 'numero') THEN
              v_bm[i] := j; v_pm_usado[j] := true; EXIT;
            ELSIF v_pass = 2 AND (pm ->> 'artigo_id') IS NOT DISTINCT FROM (b ->> 'artigo_id') THEN
              v_bm[i] := j; v_pm_usado[j] := true; EXIT;
            ELSIF v_pass = 3 AND (pm ->> 'artigo_id') IS NULL AND (pm ->> 'numero') = (b ->> 'numero') THEN
              v_bm[i] := j; v_pm_usado[j] := true; EXIT;
            END IF;
          END LOOP;
        END LOOP;
      END LOOP;

      -- (3) o estado DESEJADO de cada bloco: passada 1 = o Tecido 1 (alimenta `v_t1ext`), passada 2 = os demais blocos
      v_des_m := array_fill(NULL::jsonb, ARRAY[greatest(v_nb, 1)]);
      v_t1ext := '[]'::jsonb;
      FOR v_pass IN 1..2 LOOP
        FOR i IN 1..v_nb LOOP
          b := v_blocos -> (i - 1);
          v_is_t1 := (b ->> 'tipo') = 'tecido' AND (b ->> 'numero')::integer = 1;
          CONTINUE WHEN (v_pass = 1) <> v_is_t1;
          j := v_bm[i];
          pm := CASE WHEN j > 0 THEN v_cur -> (j - 1) END;
          v_cvs := b -> 'vars';
          v_pvs := coalesce(pm -> 'vars', '[]'::jsonb);
          ncv := jsonb_array_length(v_cvs);
          npv := jsonb_array_length(v_pvs);
          v_vm := array_fill(0, ARRAY[greatest(ncv, 1)]);
          v_pu := array_fill(false, ARRAY[greatest(npv, 1)]);
          -- cor do card -> cor do plano: pela variante; depois a "planejada" (sem variante real) de mesma cor + apelido, se for a UNICA candidata dos dois lados
          FOR n IN 1..ncv LOOP
            FOR k IN 1..npv LOOP
              IF NOT v_pu[k] AND (v_pvs -> (k - 1)) ->> 'vt' = (v_cvs -> (n - 1)) ->> 'vt' THEN
                v_vm[n] := k; v_pu[k] := true; EXIT;
              END IF;
            END LOOP;
          END LOOP;
          FOR n IN 1..ncv LOOP
            CONTINUE WHEN v_vm[n] <> 0;
            cv := v_cvs -> (n - 1);
            CONTINUE WHEN (cv ->> 'cor_id') IS NULL;
            v_key := (cv ->> 'cor_id') || '|' || coalesce(cv ->> 'ap', '');
            v_cnt_c := 0;
            FOR m IN 1..ncv LOOP
              IF v_vm[m] = 0 AND ((v_cvs -> (m - 1)) ->> 'cor_id') IS NOT NULL AND ((v_cvs -> (m - 1)) ->> 'cor_id') || '|' || coalesce((v_cvs -> (m - 1)) ->> 'ap', '') = v_key THEN
                v_cnt_c := v_cnt_c + 1;
              END IF;
            END LOOP;
            v_cnt_p := 0;
            k := 0;
            FOR m IN 1..npv LOOP
              pv := v_pvs -> (m - 1);
              IF NOT v_pu[m] AND (pv ->> 'vt') IS NULL AND (pv ->> 'cor_id') IS NOT NULL AND (pv ->> 'cor_id') || '|' || coalesce(pv ->> 'ap', '') = v_key THEN
                v_cnt_p := v_cnt_p + 1;
                k := m;
              END IF;
            END LOOP;
            IF v_cnt_c = 1 AND v_cnt_p = 1 THEN
              v_vm[n] := k; v_pu[k] := true;
            END IF;
          END LOOP;

          v_dv := '[]'::jsonb;
          IF v_is_t1 THEN
            FOR n IN 1..ncv LOOP
              cv := v_cvs -> (n - 1);
              pv := CASE WHEN v_vm[n] > 0 THEN v_pvs -> (v_vm[n] - 1) END;
              v_gr := v_grades -> (cv ->> 'ordem');
              v_g := coalesce(v_gr -> 'g', '{}'::jsonb);
              v_t := coalesce((v_gr ->> 't')::integer, 0);
              v_dist := CASE WHEN jsonb_typeof(pv -> 'dist') = 'object' THEN pv -> 'dist' ELSE '{}'::jsonb END;
              IF v_dist <> '{}'::jsonb THEN
                -- soma das lojas por tamanho e o total da distribuicao x o que o card tem agora
                SELECT coalesce(jsonb_object_agg(s.k, s.q), '{}'::jsonb), coalesce(sum(s.q), 0)
                  INTO v_dg, v_dt
                  FROM (SELECT ce.key AS k, sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) AS q
                          FROM jsonb_each(v_dist) AS l,
                               LATERAL jsonb_each(CASE WHEN jsonb_typeof(l.value) = 'object' AND jsonb_typeof(l.value -> 'grades') = 'object' THEN l.value -> 'grades' ELSE '{}'::jsonb END) AS ce
                         GROUP BY ce.key) s
                 WHERE s.q > 0;
                SELECT coalesce(jsonb_object_agg(s.k, s.q), '{}'::jsonb)
                  INTO v_cg
                  FROM (SELECT ce.key AS k, CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END AS q
                          FROM jsonb_each(CASE WHEN jsonb_typeof(v_g) = 'object' THEN v_g ELSE '{}'::jsonb END) AS ce) s
                 WHERE s.q > 0;
                IF v_dg IS DISTINCT FROM v_cg OR v_dt IS DISTINCT FROM v_t::numeric THEN
                  v_nd := public._e1_dist_refazer(v_dist, v_t, v_prop, v_tams, v_tipo);
                  IF v_nd IS DISTINCT FROM v_dist THEN
                    SELECT concat_ws(' - ', c.nome, a.nome) INTO v_label
                      FROM public.variantes_tecido vt LEFT JOIN public.cores c ON c.id = vt.cor_id LEFT JOIN public.cores_apelido a ON a.id = vt.cor_apelido_id
                     WHERE vt.id = (cv ->> 'vt')::uuid;
                    -- 1 aviso por cor mesmo com o card em 2 vagas
                    v_aviso := jsonb_build_object('tipo', 'distribuicao_refeita', 'modelo_id', _modelo, 'nome', v_nome, 'variante_tecido_id', cv -> 'vt', 'cor', v_label);
                    IF NOT jsonb_contains(v_av, jsonb_build_array(v_aviso)) THEN
                      v_av := v_av || v_aviso;
                    END IF;
                    v_dist := v_nd;
                  END IF;
                END IF;
              END IF;
              v_dv := v_dv || jsonb_build_object('vt', cv -> 'vt', 'cor_id', cv -> 'cor_id', 'ap', cv -> 'ap', 'ordem', n, 'mult', cv -> 'mult', 'g', v_g, 't', v_t,
                                                 'dist', v_dist, 'atende', NULL::jsonb, 'oculta', false);
            END LOOP;
          ELSE
            -- ligacao do forro/T2: a lista do card filtrada pelas cores do T1 (as do card + as "nao usadas" que o plano guarda); `atende` do plano = espelho de atendeDoBom
            v_bp := '[]'::jsonb;
            FOR n IN 1..ncv LOOP
              cv := v_cvs -> (n - 1);
              v_bp := v_bp || jsonb_build_object('k', cv ->> 'row', 'cor_id', cv -> 'cor_id');
            END LOOP;
            v_auto := public._e1_atende_auto(v_t1ext, v_bp);
            v_bf := '[]'::jsonb;
            FOR n IN 1..ncv LOOP
              cv := v_cvs -> (n - 1);
              SELECT coalesce(jsonb_agg(c.v ORDER BY c.n), '[]'::jsonb) INTO v_ids
                FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(cv -> 'comp') = 'array' THEN cv -> 'comp' ELSE '[]'::jsonb END) WITH ORDINALITY AS c(v, n)
               WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(v_t1ext) AS t WHERE t.value ->> 'k' = c.v);
              v_atende := NULL;
              IF jsonb_array_length(v_ids) > 0 THEN
                v_lista := coalesce(v_auto -> (cv ->> 'row'), '[]'::jsonb);
                IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_ids) AS a(v) WHERE NOT jsonb_exists(v_lista, a.v))
                   AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_lista) AS a(v) WHERE NOT jsonb_exists(v_ids, a.v)) THEN
                  v_atende := NULL;
                ELSE
                  SELECT count(*) INTO v_cnt_c FROM jsonb_array_elements(v_cvs) AS e WHERE (e.value ->> 'cor_id') IS NOT DISTINCT FROM (cv ->> 'cor_id');
                  v_ok := v_cnt_c <= 1 AND (cv ->> 'cor_id') IS NOT NULL
                          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_ids) AS a(v)
                                           WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_t1ext) AS t WHERE t.value ->> 'k' = a.v AND (t.value ->> 'cor_id') IS NOT DISTINCT FROM (cv ->> 'cor_id')));
                  v_atende := CASE WHEN v_ok THEN NULL ELSE v_ids END;
                END IF;
              END IF;
              v_bf := v_bf || jsonb_build_object('k', cv ->> 'row', 'cor_id', cv -> 'cor_id', 'atende', v_atende);
            END LOOP;
            v_eff := public._e1_atende_auto(v_t1ext, v_bf);
            FOR n IN 1..ncv LOOP
              cv := v_cvs -> (n - 1);
              pv := CASE WHEN v_vm[n] > 0 THEN v_pvs -> (v_vm[n] - 1) END;
              v_atende := (v_bf -> (n - 1)) -> 'atende';
              v_lista := coalesce(v_eff -> (cv ->> 'row'), '[]'::jsonb);
              IF jsonb_array_length(v_lista) > 0 THEN
                SELECT coalesce(sum((t.value ->> 't')::integer), 0)::integer INTO v_t
                  FROM jsonb_array_elements(v_t1ext) AS t WHERE jsonb_exists(v_lista, t.value ->> 'k');
                SELECT coalesce(jsonb_object_agg(s.k, s.q), '{}'::jsonb)
                  INTO v_g
                  FROM (SELECT ce.key AS k, sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) AS q
                          FROM jsonb_array_elements(v_t1ext) AS t,
                               LATERAL jsonb_each(CASE WHEN jsonb_typeof(t.value -> 'g') = 'object' THEN t.value -> 'g' ELSE '{}'::jsonb END) AS ce
                         WHERE jsonb_exists(v_lista, t.value ->> 'k')
                         GROUP BY ce.key) s;
              ELSE
                v_g := coalesce(pv -> 'g', '{}'::jsonb);
                v_t := coalesce((pv ->> 't')::integer, 0);
              END IF;
              v_dv := v_dv || jsonb_build_object('vt', cv -> 'vt', 'cor_id', cv -> 'cor_id', 'ap', cv -> 'ap', 'ordem', n, 'mult', cv -> 'mult', 'g', v_g, 't', v_t,
                                                 'dist', '{}'::jsonb, 'atende', v_atende, 'oculta', false);
            END LOOP;
          END IF;

          -- o que SO o plano tem e fica: oculta, planejada (sem variante real), 0 pc ("nao usada"); a de artigo que saiu do bloco cai
          v_ord := ncv;
          FOR k IN 1..npv LOOP
            CONTINUE WHEN v_pu[k];
            pv := v_pvs -> (k - 1);
            v_zero := coalesce((pv ->> 't')::integer, 0) = 0
                      AND NOT EXISTS (SELECT 1 FROM jsonb_each(CASE WHEN jsonb_typeof(pv -> 'g') = 'object' THEN pv -> 'g' ELSE '{}'::jsonb END) AS ce
                                       WHERE CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END > 0);
            CONTINUE WHEN NOT (coalesce((pv ->> 'oculta')::boolean, false) OR (pv ->> 'vt') IS NULL OR v_zero);
            IF (pv ->> 'vt') IS NOT NULL THEN
              SELECT EXISTS (SELECT 1 FROM public.variantes_tecido x
                              WHERE x.id = (pv ->> 'vt')::uuid AND x.artigo_id IS NOT NULL
                                AND x.artigo_id::text <> coalesce(b ->> 'artigo_id', '')
                                AND x.artigo_id::text NOT IN (SELECT e.value ->> 'art' FROM jsonb_array_elements(v_cvs) AS e WHERE (e.value ->> 'art') IS NOT NULL))
                INTO v_fora;
              CONTINUE WHEN v_fora;
            END IF;
            v_ord := v_ord + 1;
            v_cor := jsonb_build_object('cor_id', pv -> 'cor_id', 'ap', pv -> 'ap');
            IF (pv ->> 'vt') IS NOT NULL THEN
              -- a cor real da variante (o plano antigo pode ter guardado cor_id NULL; e dela que o atendimento por cor base le)
              SELECT jsonb_build_object('cor_id', x.cor_id, 'ap', x.cor_apelido_id) INTO v_cor FROM public.variantes_tecido x WHERE x.id = (pv ->> 'vt')::uuid;
            END IF;
            v_dv := v_dv || jsonb_build_object('vt', pv -> 'vt', 'cor_id', v_cor -> 'cor_id', 'ap', v_cor -> 'ap', 'ordem', v_ord, 'mult', pv -> 'mult', 'g', pv -> 'g', 't', pv -> 't',
                                               'dist', CASE WHEN v_is_t1 THEN pv -> 'dist' ELSE '{}'::jsonb END, 'atende', pv -> 'atende', 'oculta', pv -> 'oculta');
          END LOOP;

          -- consumo: o do card (CAD > 0, senao BOM); 0 = o consumo que o plano ja tinha para o mesmo artigo
          v_cons := (b ->> 'consumo')::numeric;
          IF coalesce(v_cons, 0) = 0 AND pm IS NOT NULL AND coalesce((pm ->> 'consumo')::numeric, 0) > 0 AND (pm ->> 'artigo_id') IS NOT NULL THEN
            v_cons := (pm ->> 'consumo')::numeric;
          END IF;
          v_des_m[i] := jsonb_build_object('tipo', b ->> 'tipo', 'numero', (b ->> 'numero')::integer, 'artigo_id', b -> 'artigo_id', 'consumo', coalesce(v_cons, 0),
                                           'loss', (b ->> 'loss')::numeric, 'vars', v_dv);
          IF v_is_t1 THEN
            -- as cores do T1 para o atendimento (ruling 27): as do card (na ordem) e as "nao usadas" REAIS do plano (depois); a cor so PLANEJADA (sem variante real) nao entra
            SELECT coalesce(jsonb_agg(jsonb_build_object('k', e.value ->> 'vt',
                                                         'cor_id', e.value -> 'cor_id', 'cor_apelido_id', e.value -> 'ap', 't', e.value -> 't', 'g', e.value -> 'g') ORDER BY e.n), '[]'::jsonb)
              INTO v_t1ext
              FROM jsonb_array_elements(v_dv) WITH ORDINALITY AS e(value, n)
             WHERE (e.value ->> 'vt') IS NOT NULL;
          END IF;
        END LOOP;
      END LOOP;

      -- (4) o desejado inteiro: blocos do card (ordem 0..n-1), depois os rascunhos do plano (material SEM artigo e sem bloco no card; renumerado se o numero colidir)
      v_des := '[]'::jsonb;
      FOR i IN 1..v_nb LOOP
        v_des := v_des || (v_des_m[i] || jsonb_build_object('ordem', i - 1));
      END LOOP;
      FOR j IN 1..v_npm LOOP
        CONTINUE WHEN v_pm_usado[j];
        pm := v_cur -> (j - 1);
        CONTINUE WHEN (pm ->> 'artigo_id') IS NOT NULL;
        v_numero := (pm ->> 'numero')::integer;
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_des) AS e WHERE e.value ->> 'tipo' = pm ->> 'tipo' AND (e.value ->> 'numero')::integer = v_numero) THEN
          SELECT max((e.value ->> 'numero')::integer) + 1 INTO v_numero FROM jsonb_array_elements(v_des) AS e WHERE e.value ->> 'tipo' = pm ->> 'tipo';
        END IF;
        v_des := v_des || jsonb_build_object('tipo', pm ->> 'tipo', 'numero', v_numero, 'artigo_id', NULL::jsonb, 'consumo', pm -> 'consumo', 'loss', pm -> 'loss',
                                             'ordem', jsonb_array_length(v_des), 'vars', pm -> 'vars');
      END LOOP;

      -- (5) so escreve se difere (material/cor ou proporcao). Sem mudanca: sai (sem trava, sem bump). Com mudanca e a `colecoes` ainda sem trava: trava (a MESMA linha e o MESMO modo do
      -- Salvar do Plan. Tecido, `FOR UPDATE`) e recalcula; com a trava, o bump do plano (1 por plano) vem ANTES da escrita (colecoes -> plan_tecido -> vaga).
      v_prop_dif := coalesce(v_sl_prop, '{}'::jsonb) IS DISTINCT FROM v_prop;
      v_mudou := v_des IS DISTINCT FROM v_cur_cmp;
      IF NOT (v_mudou OR v_prop_dif) THEN
        EXIT;
      END IF;
      IF NOT (sl.plan_id = ANY (v_travados)) THEN
        PERFORM 1 FROM public.colecoes c WHERE c.id = sl.colecao_id FOR UPDATE;
        v_travados := v_travados || sl.plan_id;
        CONTINUE;
      END IF;
      IF NOT (sl.plan_id = ANY (v_bumped)) THEN
        UPDATE public.plan_tecido SET updated_at = now() WHERE id = sl.plan_id;
        v_bumped := v_bumped || sl.plan_id;
      END IF;
      IF v_prop_dif THEN
        UPDATE public.plan_tecido_slots SET proporcoes = v_prop WHERE id = sl.slot_id;
      END IF;
      IF v_mudou THEN
        DELETE FROM public.plan_tecido_materiais WHERE slot_id = sl.slot_id AND tipo = ANY (v_tipos_derivados);
        FOR i IN 0..jsonb_array_length(v_des) - 1 LOOP
          b := v_des -> i;
          INSERT INTO public.plan_tecido_materiais (tenant_id, slot_id, artigo_id, tipo, numero, consumo, loss_percent, ordem)
          VALUES (v_tenant, sl.slot_id, nullif(b ->> 'artigo_id', '')::uuid, b ->> 'tipo', (b ->> 'numero')::integer, coalesce((b ->> 'consumo')::numeric, 0),
                  coalesce((b ->> 'loss')::numeric, 0), (b ->> 'ordem')::integer)
          RETURNING id INTO v_mid;
          INSERT INTO public.plan_tecido_variantes (tenant_id, material_id, variante_tecido_id, cor_id, cor_apelido_id, ordem, multiplicador, grades, grade_total, distribuicao, atende, oculta)
          SELECT v_tenant, v_mid, nullif(e.value ->> 'vt', '')::uuid, nullif(e.value ->> 'cor_id', '')::uuid, nullif(e.value ->> 'ap', '')::uuid, (e.value ->> 'ordem')::integer,
                 coalesce((e.value ->> 'mult')::numeric, 1), coalesce(e.value -> 'g', '{}'::jsonb), coalesce((e.value ->> 't')::integer, 0),
                 CASE WHEN jsonb_typeof(e.value -> 'dist') = 'object' THEN e.value -> 'dist' ELSE '{}'::jsonb END,
                 CASE WHEN jsonb_typeof(e.value -> 'atende') = 'array' THEN e.value -> 'atende' END, coalesce((e.value ->> 'oculta')::boolean, false)
            FROM jsonb_array_elements(b -> 'vars') AS e;
        END LOOP;
      END IF;
      -- os avisos so valem para o que foi de fato escrito (1 por cor, mesmo com o card em 2 vagas)
      FOR i IN 0..jsonb_array_length(v_av) - 1 LOOP
        IF NOT jsonb_contains(v_avisos, jsonb_build_array(v_av -> i)) THEN
          v_avisos := v_avisos || (v_av -> i);
        END IF;
      END LOOP;
      EXIT;
    END LOOP;
  END LOOP;
  RETURN v_avisos;
END
$function$;

-- ======================================================================================================================================
-- 3) POS-CONDICOES: md5 DEPOIS das 2, ACL exata, atributos, privilegios de verdade, 1 assinatura de cada
-- ======================================================================================================================================
DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_plano_derivar(uuid)', '51421a57ad568c6a70ff696119523e92', true, 'v'),
      ('public._e1_dist_refazer(jsonb,integer,jsonb,text[],text)', '1febf8f90b3632f683bd3f660a69b8dc', false, 'i')
    ) AS f(sig, md5esp, sd, vol)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.md5esp THEN
      RAISE EXCEPTION 'e1b3_pos: % nao ficou no DEPOIS esperado (%)', r.sig, r.md5esp USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
       WHERE p.oid = to_regprocedure(r.sig)
         AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]
         AND p.prosecdef = r.sd AND p.provolatile::text = r.vol AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype::regtype::text = 'jsonb'
    ) THEN
      RAISE EXCEPTION 'e1b3_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE')
       OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'e1b3_pos: privilegios de EXECUTE de % fora do esperado (so service_role)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_e1_plano_derivar', '_e1_dist_refazer')) <> 2 THEN
    RAISE EXCEPTION 'e1b3_pos: sobrecarga inesperada de _e1_plano_derivar/_e1_dist_refazer' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
