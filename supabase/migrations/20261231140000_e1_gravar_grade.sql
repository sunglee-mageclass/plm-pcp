-- E1 - grade unica do card, T2 (BANCO): a GRAVACAO UNICA da grade (Programada preservada/capturada, total = soma, renumeracao do Tecido 1) e os 6 gravadores que a usam.
-- Desenho: docs/superpowers/specs/2026-12-15-e1-grade-unica-design.md (5.1, 5.2, 5.5) - plano: docs/superpowers/plans/2026-12-15-e1-grade-unica.md (T2; R2, R3, R5, R5b, R7).
-- GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b2.py (+ gen_b2_funcs.py): troca de texto EXATA sobre o vivo; nunca editar a mao.
--
-- O QUE MUDA (4 funcoes NOVAS + 6 CREATE OR REPLACE; nenhum dado, tabela, gatilho, policy ou coluna):
--   NOVAS (DEFINER, search_path=public, REVOKE de PUBLIC, anon e authenticated + GRANT service_role):
--   1) public._e1_plano_derivar(_modelo uuid) RETURNS jsonb   STUB (RETURN '[]'): a derivacao da copia do plano entra na T3 (CREATE OR REPLACE por cima)
--   2) public._e1_card_ligar_forros(_modelo uuid) RETURNS void   R5b: liga o forro/T2 do BOM (complementa_variante_ids) pelo automatico da cor base; so interno
--   3) public._e1_t1_compactar(_modelo uuid) RETURNS jsonb   R7: renumera as cores do Tecido 1 para 1..n e leva grade/oc_links e, do CAD ainda nao enviado ao corte,
--      cad_tecido_variantes.ordem do T1 (POR COR: mesma variante_tecido_id) e cad_grades (acompanha a cor; as sem cor no CAD sao apagadas); CAD cujas cores do T1 nao
--      sao as do BOM = P0001 renumerar_bloqueado: cad_diverge; {"<antigo>": <novo>}
--   4) public._e1_grade_gravar(_modelo uuid, _linhas jsonb, _proporcoes jsonb DEFAULT NULL, _incoerente text DEFAULT 'recusa') RETURNS jsonb
--      A gravacao UNICA de modelo_grades: conjunto completo (linha ausente some), `de` (renumeracao), modo TAMANHOS x PC, total = soma ('recusa' P0001 grade_nao_fecha
--      so em linha MUDADA | 'pc_vale'), linha sem peca nao grava, conta unica e "fora da proporcao" SO em card interno, Programada preservada por `de` e capturada
--      (R3), so a DIFERENCA e escrita (conjunto igual = nenhuma DML), `_proporcoes` -> modelos.proporcoes, no fim chama _e1_plano_derivar. Devolve {refeitas, avisos}.
--   REDEFINIDAS por troca de texto exata (o DELETE + INSERT de modelo_grades e a captura de Programada saem; entra a chamada de _e1_grade_gravar):
--   5) _salvar_modelo_bom_core (TAMANHOS, 'recusa'; termina com _e1_card_ligar_forros + _e1_plano_derivar)   6) _salvar_cad_completo_core (idem; `_proporcoes` = o
--      parametro; as cad_grades planejadas copiam o RESULTADO da gravacao; a escrita de modelos.proporcoes so quando difere)   7) _salvar_grade_revenda_core (TAMANHOS,
--      'recusa')   8) _replicar_cards_plan_tecido_core (TAMANHOS, 'pc_vale'; E TRAVA SEMPRE a colecao de DESTINO - `colecoes FOR UPDATE` - antes de tocar plan_tecido, mesmo com
--      revBase nulo: so a comparacao do rev fica condicional; ver EFEITOS (e))   9) importar_modelo_linha (TAMANHOS, 'recusa')   10) _aplicar_plan_tecido_grade_core
--      (TAMANHOS, 'pc_vale'; `changed` = o conjunto mudou de verdade).
--   NAO muda (so testados sob a trava na T6): PA/PI/simulacao/produto (_criar_card_produto_*, _salvar_produto_*, _replicar_produtos_*, _aplicar_produto_ao_modelo_core,
--   _aplicar_sim_no_modelo_core, exportar_salvar_grades) e _plan_tecido_gravar_bom_core (R4: vira casca na T4).
--   Quem chama: salvar_card_planejamento (Sheet), salvar_modelo_bom, salvar_cad_completo, salvar_grade_revenda/exportar_salvar_grades/_salvar_produto_importado_core
--   (revenda), replicar do Plan. Tecido, importar planilha, aplicar_plan_tecido_grade (sem chamador no front).
--
-- DEPLOY: banco ANTES do site (nada no site depende; o Salvar de hoje continua valendo, agora com total = soma). Ordem do kit: 130000 -> 140000 -> 150000 -> 160000 -> SITE.
-- Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- CORPOS VALIDADOS: sem `SET LOCAL check_function_bodies = off` (as 4 novas sao criadas ANTES dos cores que as chamam; erro de sintaxe plpgsql aborta a ida).
-- TRAVAS: SO catalogo (4 CREATE FUNCTION + 6 CREATE OR REPLACE + ACL). Nenhuma trava de tabela de public, nada em auth/storage/realtime. lock_timeout 1500ms: 55P03
-- ou 40P01 = nada mudou, rodar de novo. Qualquer hora.
-- Idempotente: a guarda aceita os 6 cores TODOS no ANTES com as 4 novas AUSENTES (1a vez) ou TODOS no DEPOIS com as 4 novas no DEPOIS (reaplicacao); qualquer outro
-- estado (inclusive a _e1_plano_derivar ja substituida pela T3) = P0001 e1b2_dep e nada muda.
-- EFEITOS PARA O DONO: (a) o Salvar de qualquer gravador interno passa a RECUSAR (P0001 grade_nao_fecha) linha MUDADA cujo total nao fecha com os tamanhos (a legada
-- intocada passa ate a correcao unica); (b) a Programada deixa de sumir nos gravadores que a apagavam (CAD, revenda, replicar, aplicar grade); (c) o CAD/BOM novo
-- grava a ligacao do forro/T2 (complementa_variante_ids) pelo automatico da cor base quando ela nao existe; (d) linha de grade sem peca nao e mais gravada pelo CAD.
-- (e) [ruling 29, correcao da T3] replicar cards do Plan. Tecido para uma colecao que NAO e a aberta (revBase nulo) passa a esperar a trava `colecoes` do destino ANTES de
-- escrever em plan_tecido (hoje escrevia primeiro e o gatilho trg_colab_bump pedia a colecao depois: ordem inversa da do Salvar do Plan. Tecido e da derivacao do card =
-- deadlock 40P01 se os dois rodassem juntos). Efeito visivel: o replicar espera alguns ms um Salvar da mesma colecao; nada muda no resultado.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)
--     ANTES  b4a535dccfcdbe5d8875e42981a54806   (= producao pos-61o = copia local)
--     DEPOIS d166aa65a0e997a852dc7e5c855a3b86
--   public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)
--     ANTES  85840bcf164eb3d5d0089e62e5db9cd3   (= producao pos-61o = copia local)
--     DEPOIS 8aed45445f9898c995809bc3820602d0
--   public._salvar_grade_revenda_core(uuid,jsonb,integer)
--     ANTES  32752fa9f75799b042773b0c44fd4029   (= producao pos-61o = copia local)
--     DEPOIS 5b28bacde0a2b66db319627430892206
--   public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)
--     ANTES  243e4d913b2908d95159b509c88b6f84   (= producao pos-61o = copia local)
--     DEPOIS 8d000c08a05e8b90ba8c4f8bfcd423ab
--   public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)
--     ANTES  11f11d747f9062fa5b6c44e5d4a6b34c   (= producao pos-61o = copia local)
--     DEPOIS 368d278e7baa9601c468095f742cf357
--   public._aplicar_plan_tecido_grade_core(uuid,jsonb)
--     ANTES  e072c6a27dafbd037a956620406e54ca   (= producao pos-61o = copia local)
--     DEPOIS 466c4d463c20021d5ac97f0c238f6990
--   public._e1_plano_derivar(uuid)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 876cc3bbc12acc51424be2c70e4169ea
--   public._e1_card_ligar_forros(uuid)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 7d24eb5bea1409b26673ba49bc16655f
--   public._e1_t1_compactar(uuid)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 9ec402b5a65a968562b5adb9524256da
--   public._e1_grade_gravar(uuid,jsonb,jsonb,text)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 21dd300904ed81742bc010efbcac2e79
--   dependencias (md5 COMPLETO exigido pela guarda; as funcoes novas as chamam; todas da migration 20261231130000):
--     public._e1_tamanhos_loja(uuid)   632c4eccc4624e3ab65946b70110f16e   - grade de tamanhos da loja (tenant_config.tamanhos_grade)
--     public._e1_destrinchar(integer,jsonb,text[],text)   32ee7f8c4ca0441c36a48855cfe21f1a   - a CONTA UNICA (maior resto sobre _split_maior_resto)
--     public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text)   203f68c8dec6e1c0655571d7e9cfde03   - regra do "fora da proporcao" (fora_antes das refeitas)
--     public._e1_atende_auto(jsonb,jsonb)   3823a1cc954f56ee862796d2054fe7fa   - forro automatico pela cor base (espelho de atendimentoDoBloco)
-- ====================================================================================
-- Volta (LIFO): SITE -> supabase/rollback/20261231140000_e1_gravar_grade_down.sql (devolve os 6 textos de ANTES e DROPa as 4 novas) DEPOIS dos _down das migrations
-- SEGUINTES da frente (180000 -> 160000 -> 150000), que usam estas funcoes; o _down desta RECUSA enquanto a _e1_plano_derivar nao for o stub (a 150000 volta primeiro).
-- INVERSOS ANTIGOS que passam a RECUSAR enquanto esta migration estiver viva (guarda md5 do ANTES): _salvar_modelo_bom_core: 20261221120000_fechamento_travas_down.sql; _salvar_cad_completo_core: 20261221120000_fechamento_travas_down.sql; _replicar_cards_plan_tecido_core: 20261229130000_ncm_replicar_so_valido_down.sql
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias da T1 no md5 COMPLETO; os 6 cores TODOS no ANTES (com as 4 novas ausentes) ou TODOS no DEPOIS (com as 4 novas no DEPOIS)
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
      ('public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text)', '203f68c8dec6e1c0655571d7e9cfde03'),
      ('public._e1_atende_auto(jsonb,jsonb)', '3823a1cc954f56ee862796d2054fe7fa')
    ) AS f(sig, esperado)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.esperado THEN
      RAISE EXCEPTION 'e1b2_dep: % com texto inesperado (md5 %) - aplique a 20261231130000 / outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)', 'b4a535dccfcdbe5d8875e42981a54806', 'd166aa65a0e997a852dc7e5c855a3b86'),
      ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', '85840bcf164eb3d5d0089e62e5db9cd3', '8aed45445f9898c995809bc3820602d0'),
      ('public._salvar_grade_revenda_core(uuid,jsonb,integer)', '32752fa9f75799b042773b0c44fd4029', '5b28bacde0a2b66db319627430892206'),
      ('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)', '243e4d913b2908d95159b509c88b6f84', '8d000c08a05e8b90ba8c4f8bfcd423ab'),
      ('public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)', '11f11d747f9062fa5b6c44e5d4a6b34c', '368d278e7baa9601c468095f742cf357'),
      ('public._aplicar_plan_tecido_grade_core(uuid,jsonb)', 'e072c6a27dafbd037a956620406e54ca', '466c4d463c20021d5ac97f0c238f6990')
    ) AS f(sig, antes, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v = r.antes THEN
      v_antes := v_antes + 1;
    ELSIF v = r.depois THEN
      v_depois := v_depois + 1;
    ELSE
      RAISE EXCEPTION 'e1b2_dep: % com texto inesperado (md5 %) - outra frente mexeu; nao sobrescrevo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_plano_derivar(uuid)', '876cc3bbc12acc51424be2c70e4169ea'),
      ('public._e1_card_ligar_forros(uuid)', '7d24eb5bea1409b26673ba49bc16655f'),
      ('public._e1_t1_compactar(uuid)', '9ec402b5a65a968562b5adb9524256da'),
      ('public._e1_grade_gravar(uuid,jsonb,jsonb,text)', '21dd300904ed81742bc010efbcac2e79')
    ) AS f(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NULL THEN
      v_ausentes := v_ausentes + 1;
    ELSIF v = r.depois THEN
      v_novas_ok := v_novas_ok + 1;
    ELSE
      RAISE EXCEPTION 'e1b2_dep: % ja existe com outro texto (md5 %) - nao sobrescrevo (se for a derivacao da T3, desfaca a 150000 antes)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT ((v_antes = 6 AND v_ausentes = 4) OR (v_depois = 6 AND v_novas_ok = 4)) THEN
    RAISE EXCEPTION 'e1b2_dep: estado misto (cores no antes: %, no depois: %; novas ausentes: %, no depois: %) - confira antes de aplicar', v_antes, v_depois, v_ausentes, v_novas_ok
      USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) AS 4 FUNCOES NOVAS (na ordem de dependencia)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._e1_plano_derivar(_modelo uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- STUB da T2 (E1): a derivacao da COPIA do plano (R5/R6: blocos, cores e pc do card -> plan_tecido_*) entra na T3 (20261231150000_e1_derivar_plano),
  -- que SUBSTITUI este corpo por CREATE OR REPLACE (mesma assinatura e mesmos atributos: DEFINER, search_path=public, EXECUTE so service_role).
  -- Ate la nao ha o que derivar: devolve a lista vazia de avisos. Quem chama: _e1_grade_gravar (no fim) e os 3 cores de BOM (no fim do Salvar).
  RETURN '[]'::jsonb;
END
$function$;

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
  -- R5b: LIGACAO do forro/Tecido 2... no CARD. Para cada cor de bloco FORA do Tecido 1 que ainda NAO tem `complementa_variante_ids` (NULL ou lista vazia), grava a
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
  -- cada bloco fora do T1 (tecido nr >= 2, forro, entretela): as cores dele na ordem (k = id da LINHA, unico), com a lista a mao quando existe
  FOR b IN
    SELECT mt.id
      FROM public.modelo_tecidos mt
     WHERE mt.modelo_id = _modelo AND NOT (mt.tipo = 'tecido' AND mt.numero = 1)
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

CREATE OR REPLACE FUNCTION public._e1_t1_compactar(_modelo uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_origem text;
  v_enviado boolean;
  v_mt uuid;
  v_cad uuid;
  v_corte boolean;
  v_map jsonb := '{}'::jsonb;
  v_nova jsonb := '{}'::jsonb;
  v_cmap jsonb := '{}'::jsonb;
  v_i integer := 0;
  v_novos integer[];
  v_cordens integer[];
  v_nova_c integer;
  r record;
  c_off constant integer := 1000000;
BEGIN
  -- R7 (renumeracao do Tecido 1, so card INTERNO ainda NAO enviado a Explosao): as cores do T1 passam a 1..n na ordem atual (`ordem`, id) e o que e
  -- chaveado pelo numero acompanha: modelo_grades.variante_numero, modelo_tecido_oc_links.ordem (tecido nr 1) e, do CAD que ainda NAO foi ao corte,
  -- cad_tecido_variantes.ordem do T1 e cad_grades.variante_numero. modelo_skus nao precisa (a chave e o uuid da variante). Devolve {"<antigo>": <novo>} so
  -- do que MUDA NO BOM; vazio = ja contiguo (nenhuma DML). Card com linha em cq_variantes, cq_pos_variantes, direcionamento ou direcionamento_lojas do CAD =
  -- P0001 renumerar_bloqueado: <tabela> (nada muda).
  -- CAD (ruling 21): o CAD e remapeado POR COR, nunca por numero (o CAD pode ter numeracao diferente da do BOM). (1) cad_grades sem cor no T1 do CAD (a mesma
  -- regra da poda do CAD: o numero tem de ser `ordem` de uma cor do T1 do CAD) sao APAGADAS; (2) cad_tecido_variantes.ordem do T1 vai para a ordem nova da
  -- MESMA variante_tecido_id no BOM, e cad_grades acompanha a cor (numero antigo do CAD -> cor -> numero novo); (3) o conjunto de cores do T1 do CAD tem de ser
  -- IGUAL ao do BOM (e sem cor repetida/nula nem ordem repetida), senao P0001 renumerar_bloqueado: cad_diverge (a T5 salva esses CADs pelo _salvar_cad_completo_core).
  -- Todas as recusas vem ANTES de qualquer DML (uma recusa nao deixa nada pela metade). CAD ja enviado ao corte = cad_enviado_corte. Sem CAD = so o BOM.
  SELECT m.origem, coalesce(m.enviado_cad, false) INTO v_origem, v_enviado FROM public.modelos m WHERE m.id = _modelo;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'renumerar_modelo_inexistente' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(v_origem, 'interno') <> 'interno' OR v_enviado THEN
    RETURN '{}'::jsonb;
  END IF;
  SELECT mt.id INTO v_mt
    FROM public.modelo_tecidos mt
   WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1
   ORDER BY mt.created_at, mt.id
   LIMIT 1;
  IF v_mt IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;
  FOR r IN SELECT mtv.id, mtv.ordem, mtv.variante_tecido_id FROM public.modelo_tecido_variantes mtv WHERE mtv.modelo_tecido_id = v_mt ORDER BY mtv.ordem, mtv.id LOOP
    v_i := v_i + 1;
    IF r.variante_tecido_id IS NOT NULL THEN
      v_nova := v_nova || jsonb_build_object(r.variante_tecido_id::text, v_i);
    END IF;
    IF r.ordem <> v_i THEN
      v_map := v_map || jsonb_build_object(r.ordem::text, v_i);
    END IF;
  END LOOP;
  IF v_map = '{}'::jsonb THEN
    RETURN '{}'::jsonb;
  END IF;
  IF EXISTS (SELECT 1 FROM public.modelo_tecido_variantes mtv WHERE mtv.modelo_tecido_id = v_mt GROUP BY mtv.ordem HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'renumerar_bloqueado: ordem_duplicada' USING ERRCODE = 'P0001';
  END IF;
  -- bloqueios (R7): historico/direcionamento chaveados pelo numero da cor
  SELECT c.id, coalesce(c.enviado_corte, false) INTO v_cad, v_corte FROM public.cad c WHERE c.modelo_id = _modelo LIMIT 1;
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
  -- linha de grade do CARD sem cor (numero que nao e ordem do T1) cujo numero e um DESTINO da renumeracao: nao decide por ninguem (nunca duas linhas no mesmo numero)
  SELECT array_agg(x.value::integer) INTO v_novos FROM jsonb_each_text(v_map) AS x;
  IF EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo AND NOT jsonb_exists(v_map, g.variante_numero::text) AND g.variante_numero = ANY (v_novos)) THEN
    RAISE EXCEPTION 'renumerar_bloqueado: grade_sem_cor' USING ERRCODE = 'P0001';
  END IF;
  -- CAD: as cores do T1 do CAD = as do BOM (por variante_tecido_id), sem cor nula/repetida nem ordem repetida; senao nao ha como saber qual numero e de qual cor
  IF v_cad IS NOT NULL THEN
    IF EXISTS (
         SELECT 1 FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
          WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1 AND x.variante_tecido_id IS NULL)
       OR EXISTS (
         SELECT 1 FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
          WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1 GROUP BY x.variante_tecido_id HAVING count(*) > 1)
       OR EXISTS (
         SELECT 1 FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
          WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1 GROUP BY x.ordem HAVING count(*) > 1)
       OR EXISTS (SELECT 1 FROM public.modelo_tecido_variantes mtv WHERE mtv.modelo_tecido_id = v_mt AND mtv.variante_tecido_id IS NOT NULL
                   GROUP BY mtv.variante_tecido_id HAVING count(*) > 1)
       OR EXISTS (
         SELECT mtv.variante_tecido_id FROM public.modelo_tecido_variantes mtv WHERE mtv.modelo_tecido_id = v_mt AND mtv.variante_tecido_id IS NOT NULL
         EXCEPT
         SELECT x.variante_tecido_id FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
          WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1)
       OR EXISTS (
         SELECT x.variante_tecido_id FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
          WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1
         EXCEPT
         SELECT mtv.variante_tecido_id FROM public.modelo_tecido_variantes mtv WHERE mtv.modelo_tecido_id = v_mt AND mtv.variante_tecido_id IS NOT NULL) THEN
      RAISE EXCEPTION 'renumerar_bloqueado: cad_diverge' USING ERRCODE = 'P0001';
    END IF;
    -- numero antigo do CAD -> numero novo da MESMA cor (so o que muda)
    FOR r IN
      SELECT x.ordem, x.variante_tecido_id
        FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
       WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1
       ORDER BY x.ordem
    LOOP
      v_nova_c := (v_nova ->> r.variante_tecido_id::text)::integer;
      IF r.ordem <> v_nova_c THEN
        v_cmap := v_cmap || jsonb_build_object(r.ordem::text, v_nova_c);
      END IF;
    END LOOP;
    SELECT array_agg(x.ordem) INTO v_cordens
      FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
     WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1;
  END IF;
  -- (0) CAD: grade sem cor no T1 do CAD sai (a mesma regra da poda do CAD), ANTES de qualquer renumeracao
  IF v_cad IS NOT NULL AND EXISTS (SELECT 1 FROM public.cad_grades g WHERE g.cad_id = v_cad AND g.variante_numero <> ALL (v_cordens)) THEN
    DELETE FROM public.cad_grades g WHERE g.cad_id = v_cad AND g.variante_numero <> ALL (v_cordens);
  END IF;
  -- (1) o proprio Tecido 1
  v_i := 0;
  FOR r IN SELECT mtv.id, mtv.ordem FROM public.modelo_tecido_variantes mtv WHERE mtv.modelo_tecido_id = v_mt ORDER BY mtv.ordem, mtv.id LOOP
    v_i := v_i + 1;
    IF r.ordem <> v_i THEN
      UPDATE public.modelo_tecido_variantes SET ordem = v_i WHERE id = r.id;
    END IF;
  END LOOP;
  -- (2) a grade do card (sem unique no numero: 1 UPDATE; cada linha le o numero ANTIGO dela)
  UPDATE public.modelo_grades g
     SET variante_numero = (v_map ->> g.variante_numero::text)::integer
   WHERE g.modelo_id = _modelo AND jsonb_exists(v_map, g.variante_numero::text);
  -- (3) vinculos de OC do Tecido 1: ha UNIQUE no numero => 2 fases (leva os que mudam para uma faixa livre, depois poe o numero novo)
  UPDATE public.modelo_tecido_oc_links l SET ordem = l.ordem + c_off
   WHERE l.modelo_id = _modelo AND l.tipo = 'tecido' AND l.numero = 1 AND jsonb_exists(v_map, l.ordem::text);
  UPDATE public.modelo_tecido_oc_links l SET ordem = (v_map ->> (l.ordem - c_off)::text)::integer
   WHERE l.modelo_id = _modelo AND l.tipo = 'tecido' AND l.numero = 1 AND l.ordem >= c_off;
  -- (4) CAD: as variantes do T1 do CAD vao para a ordem nova da mesma cor e a grade do CAD acompanha a cor (UNIQUE (cad_id, variante_numero) => 2 fases)
  IF v_cad IS NOT NULL AND v_cmap <> '{}'::jsonb THEN
    FOR r IN
      SELECT x.id, x.ordem, x.variante_tecido_id
        FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
       WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1
    LOOP
      v_nova_c := (v_nova ->> r.variante_tecido_id::text)::integer;
      IF r.ordem <> v_nova_c THEN
        UPDATE public.cad_tecido_variantes SET ordem = v_nova_c WHERE id = r.id;
      END IF;
    END LOOP;
    UPDATE public.cad_grades g SET variante_numero = g.variante_numero + c_off
     WHERE g.cad_id = v_cad AND jsonb_exists(v_cmap, g.variante_numero::text);
    UPDATE public.cad_grades g SET variante_numero = (v_cmap ->> (g.variante_numero - c_off)::text)::integer
     WHERE g.cad_id = v_cad AND g.variante_numero >= c_off;
  END IF;
  RETURN v_map;
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_grade_gravar(_modelo uuid, _linhas jsonb, _proporcoes jsonb DEFAULT NULL::jsonb, _incoerente text DEFAULT 'recusa'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_interno boolean;
  v_tipo text;
  v_oc boolean;
  v_prop_old jsonb;
  v_prop_ef jsonb;
  v_prop_mudou boolean;
  v_tams text[];
  v_n integer;
  i integer;
  j integer;
  e jsonb;
  v_txt text;
  v_vn integer;
  v_de integer;
  v_vns integer[] := '{}'::integer[];
  v_des integer[] := '{}'::integer[];
  v_exp boolean[] := '{}'::boolean[];
  v_dex integer[] := '{}'::integer[];
  v_oid uuid[];
  v_usados uuid[] := '{}'::uuid[];
  v_id uuid;
  v_tem_old boolean;
  v_old_g jsonb;
  v_old_t integer;
  v_old_p jsonb;
  v_old_vn integer;
  v_tot_in numeric;
  v_soma numeric;
  v_g jsonb;
  v_t numeric;
  v_destr boolean;
  v_refaz boolean;
  v_f_vn integer[] := '{}'::integer[];
  v_f_g jsonb[] := '{}'::jsonb[];
  v_f_t integer[] := '{}'::integer[];
  v_f_p jsonb[] := '{}'::jsonb[];
  v_f_oid uuid[] := '{}'::uuid[];
  v_f_ovn integer[] := '{}'::integer[];
  v_f_og jsonb[] := '{}'::jsonb[];
  v_f_ot integer[] := '{}'::integer[];
  v_f_op jsonb[] := '{}'::jsonb[];
  v_manter uuid[] := '{}'::uuid[];
  v_ref jsonb := '[]'::jsonb;
  v_avisos jsonb;
  v_tinha_pecas boolean;
  v_alguma_prog boolean;
BEGIN
  -- E1 T2 / desenho 5.1 + 5.5: a UNICA gravacao da grade (modelo_grades) de um card. `_linhas` = o conjunto COMPLETO (linha ausente = some):
  --   [{variante_numero int, de int|null, grade_total int, grades object|null, refazer bool|null}]
  --   - `de` = numero ANTIGO da mesma cor (renumeracao: a Programada e a linha antiga seguem a cor); ausente = o proprio variante_numero. Um `de` explicito vence
  --     o implicito (uma cor NOVA no numero X nao leva a linha antiga X que outra cor reivindicou).
  --   - `grades` objeto = modo TAMANHOS (Planejamento, CAD, revenda, importar, cor distribuida): total = soma dos tamanhos; `grade_total` ausente = a soma; que
  --     nao fecha com a soma: 'recusa' = P0001 grade_nao_fecha so se a linha MUDOU (a linha legada intocada passa); 'pc_vale' (so card interno) = o pc manda e os
  --     tamanhos sao refeitos pela conta unica.
  --   - `grades` ausente = modo PC (Plan. Tecido, so interno): os tamanhos so sao refeitos se o pc OU a proporcao mudou, a cor e nova, `refazer` = true ou pc <= 0;
  --     senao ficam os que estao (a grade feita a mao no Planejamento).
  --   - linha sem peca (total 0 e nenhum tamanho > 0) NAO e gravada. Conta unica e "fora da proporcao" SO para card interno (comprado/acessorio tem chave "UN").
  -- Escreve so a DIFERENCA (IS DISTINCT FROM; conjunto igual = nenhuma DML). Programada: preservada pela cor (`de`); card INTERNO com Ordem de Criacao enviada, sem
  -- nenhuma Programada e que RECEBE a 1a grade com pecas (antes nao tinha peca nenhuma) guarda a grade gravada como meta, em toda linha com pecas (R3).
  -- `_proporcoes` nao nulo e diferente da gravada = UPDATE em modelos.proporcoes (depois de calcular o "fora da proporcao de antes"). No fim chama a derivacao do plano.
  -- Devolve {"refeitas": [{variante_numero, antes, depois, fora_antes}], "avisos": <derivacao do plano>}. Quem decide "nao travado" e quem chama (nao chama
  -- _custo_fechado_barra aqui); o trg_aab_custo_fechado segue recusando escrita de usuario em card de custo fechado.
  IF _incoerente IS NULL OR _incoerente NOT IN ('recusa', 'pc_vale') THEN
    RAISE EXCEPTION 'grade_incoerente_invalido: use recusa ou pc_vale' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(_linhas) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: esperado uma lista' USING ERRCODE = 'P0001';
  END IF;
  SELECT m.tenant_id, m.origem, m.tamanho_tipo, coalesce(m.ordem_criacao_enviada, false), coalesce(m.proporcoes, '{}'::jsonb)
    INTO v_tenant, v_origem, v_tipo, v_oc, v_prop_old
    FROM public.modelos m WHERE m.id = _modelo;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'grade_modelo_inexistente' USING ERRCODE = 'P0001';
  END IF;
  v_interno := coalesce(v_origem, 'interno') = 'interno';
  v_prop_mudou := coalesce(jsonb_typeof(_proporcoes) = 'object' AND _proporcoes IS DISTINCT FROM v_prop_old, false);
  v_prop_ef := CASE WHEN v_prop_mudou THEN _proporcoes ELSE v_prop_old END;
  IF v_interno THEN
    v_tams := public._e1_tamanhos_loja(v_tenant);
  END IF;

  -- (1) valida as linhas e acha a linha ANTIGA de cada uma (por `de`; o `de` explicito reivindica primeiro)
  v_n := jsonb_array_length(_linhas);
  v_oid := array_fill(NULL::uuid, ARRAY[v_n]);
  FOR i IN 1..v_n LOOP
    e := _linhas -> (i - 1);
    IF jsonb_typeof(e) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'grade_linha_invalida: a linha % nao e um objeto', i USING ERRCODE = 'P0001';
    END IF;
    v_txt := e ->> 'variante_numero';
    IF v_txt IS NULL OR v_txt !~ '^[0-9]+$' OR length(v_txt) > 9 THEN
      RAISE EXCEPTION 'grade_linha_invalida: variante_numero da linha % (esperado inteiro)', i USING ERRCODE = 'P0001';
    END IF;
    v_vn := v_txt::integer;
    IF v_vn = ANY (v_vns) THEN
      RAISE EXCEPTION 'grade_linha_invalida: variante_numero % repetido', v_vn USING ERRCODE = 'P0001';
    END IF;
    v_txt := e ->> 'de';
    IF v_txt IS NULL THEN
      v_de := v_vn;
      v_exp := v_exp || false;
    ELSE
      IF v_txt !~ '^[0-9]+$' OR length(v_txt) > 9 THEN
        RAISE EXCEPTION 'grade_linha_invalida: de da linha % (esperado inteiro)', i USING ERRCODE = 'P0001';
      END IF;
      v_de := v_txt::integer;
      IF v_de = ANY (v_dex) THEN
        RAISE EXCEPTION 'grade_linha_invalida: duas linhas reivindicam a mesma cor de origem (de %)', v_de USING ERRCODE = 'P0001';
      END IF;
      v_dex := v_dex || v_de;
      v_exp := v_exp || true;
    END IF;
    v_vns := v_vns || v_vn;
    v_des := v_des || v_de;
  END LOOP;
  FOR i IN 1..v_n LOOP
    IF v_exp[i] THEN
      SELECT mg.id INTO v_id FROM public.modelo_grades mg
       WHERE mg.modelo_id = _modelo AND mg.variante_numero = v_des[i] AND NOT (mg.id = ANY (v_usados))
       ORDER BY mg.created_at, mg.id LIMIT 1;
      IF FOUND THEN
        v_oid[i] := v_id;
        v_usados := v_usados || v_id;
      END IF;
    END IF;
  END LOOP;
  FOR i IN 1..v_n LOOP
    IF NOT v_exp[i] THEN
      SELECT mg.id INTO v_id FROM public.modelo_grades mg
       WHERE mg.modelo_id = _modelo AND mg.variante_numero = v_des[i] AND NOT (mg.id = ANY (v_usados))
       ORDER BY mg.created_at, mg.id LIMIT 1;
      IF FOUND THEN
        v_oid[i] := v_id;
        v_usados := v_usados || v_id;
      END IF;
    END IF;
  END LOOP;

  -- (2) o valor FINAL de cada linha (nenhuma DML ainda: uma recusa aqui nao grava nada)
  FOR i IN 1..v_n LOOP
    e := _linhas -> (i - 1);
    v_vn := v_vns[i];
    v_tem_old := v_oid[i] IS NOT NULL;
    v_old_g := NULL; v_old_t := NULL; v_old_p := NULL; v_old_vn := NULL;
    IF v_tem_old THEN
      SELECT mg.grades, mg.grade_total, mg.grades_programada, mg.variante_numero INTO v_old_g, v_old_t, v_old_p, v_old_vn
        FROM public.modelo_grades mg WHERE mg.id = v_oid[i];
    END IF;
    v_destr := false;
    -- `grade_total` que nao e numero (ou que nao cabe em integer) = P0001 ASCII, nunca o 22P02/22003 cru; so aqui, antes de qualquer DML
    v_txt := btrim(coalesce(e ->> 'grade_total', ''));
    IF v_txt <> '' AND (v_txt !~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' OR length(v_txt) > 12) THEN
      RAISE EXCEPTION 'grade_linha_invalida: v% grade_total (esperado numero)', v_vn USING ERRCODE = 'P0001';
    END IF;
    v_tot_in := round(NULLIF(v_txt, '')::numeric);
    IF abs(v_tot_in) > 2147483647 THEN
      RAISE EXCEPTION 'grade_linha_invalida: v% grade_total (esperado numero)', v_vn USING ERRCODE = 'P0001';
    END IF;
    IF jsonb_typeof(e -> 'grades') = 'object' THEN
      -- modo TAMANHOS
      v_g := e -> 'grades';
      v_soma := coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(v_g) AS ce), 0);
      IF v_tot_in IS NULL OR v_tot_in = v_soma THEN
        v_t := v_soma;
      ELSIF _incoerente = 'pc_vale' AND v_interno THEN
        -- o pc manda: os tamanhos sao refeitos pela conta unica (o total fica o que veio)
        v_g := public._e1_destrinchar(v_tot_in::integer, v_prop_ef, v_tams, v_tipo);
        v_soma := coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(v_g) AS ce), 0);
        v_t := v_soma;
        v_destr := true;
      ELSIF v_tem_old AND v_old_g IS NOT DISTINCT FROM v_g AND v_old_t IS NOT DISTINCT FROM v_tot_in::integer THEN
        -- linha legada que nao fecha, igual a gravada (nao foi mexida): passa como esta (a correcao unica cuida dela)
        v_t := v_tot_in;
      ELSE
        RAISE EXCEPTION 'grade_nao_fecha: v% total % soma %', v_vn, v_tot_in, v_soma USING ERRCODE = 'P0001';
      END IF;
    ELSE
      -- modo PC (so card interno)
      IF NOT v_interno THEN
        RAISE EXCEPTION 'grade_pc_so_interno: v% (linha sem tamanhos so vale em card interno)', v_vn USING ERRCODE = 'P0001';
      END IF;
      v_tot_in := greatest(coalesce(v_tot_in, 0), 0);
      v_refaz := coalesce(e ->> 'refazer', '') = 'true';
      IF v_tem_old AND v_tot_in > 0 AND v_old_t IS NOT DISTINCT FROM v_tot_in::integer AND NOT v_prop_mudou AND NOT v_refaz THEN
        v_g := v_old_g;
        v_t := v_old_t;
      ELSE
        v_g := public._e1_destrinchar(v_tot_in::integer, v_prop_ef, v_tams, v_tipo);
        v_t := coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(v_g) AS ce), 0);
        v_destr := true;
      END IF;
      v_soma := coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(v_g) AS ce), 0);
    END IF;
    IF v_t > 2147483647 OR v_soma > 2147483647 THEN
      RAISE EXCEPTION 'grade_linha_invalida: v% soma dos tamanhos fora do limite', v_vn USING ERRCODE = 'P0001';
    END IF;
    -- linha sem peca nao e gravada (a antiga, se havia, sai no DELETE)
    IF NOT (v_t > 0 OR v_soma > 0) THEN
      CONTINUE;
    END IF;
    IF v_destr AND v_tem_old AND v_g IS DISTINCT FROM v_old_g THEN
      v_ref := v_ref || jsonb_build_object(
        'variante_numero', v_vn,
        'antes', jsonb_build_object('grades', v_old_g, 'grade_total', v_old_t),
        'depois', jsonb_build_object('grades', v_g, 'grade_total', v_t::integer),
        'fora_antes', public._e1_fora_da_proporcao(v_old_g, v_old_t, v_prop_old, v_tams, v_tipo));
    END IF;
    v_f_vn := array_append(v_f_vn, v_vn);
    v_f_g := array_append(v_f_g, v_g);
    v_f_t := array_append(v_f_t, v_t::integer);
    v_f_p := array_append(v_f_p, v_old_p);
    v_f_oid := array_append(v_f_oid, v_oid[i]);
    v_f_ovn := array_append(v_f_ovn, v_old_vn);
    v_f_og := array_append(v_f_og, v_old_g);
    v_f_ot := array_append(v_f_ot, v_old_t);
    v_f_op := array_append(v_f_op, v_old_p);
    IF v_oid[i] IS NOT NULL THEN
      v_manter := v_manter || v_oid[i];
    END IF;
  END LOOP;

  -- (3) Programada (R3): preservada acima (v_f_p = a da linha antiga da cor). Captura: so card INTERNO com Ordem enviada, que nao tinha peca nenhuma, passa a
  -- ter, e nao tem Programada em linha nenhuma (nula ou {}): a grade gravada vira a meta de toda linha com pecas.
  IF v_interno AND v_oc AND coalesce(array_length(v_f_vn, 1), 0) > 0 THEN
    v_tinha_pecas := EXISTS (
      SELECT 1 FROM public.modelo_grades mg
       WHERE mg.modelo_id = _modelo
         AND (coalesce(mg.grade_total, 0) > 0
              OR (jsonb_typeof(mg.grades) = 'object' AND EXISTS (SELECT 1 FROM jsonb_each(mg.grades) AS ce WHERE CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END > 0))));
    v_alguma_prog := EXISTS (SELECT 1 FROM unnest(v_f_p) AS u(p) WHERE jsonb_typeof(u.p) = 'object' AND u.p <> '{}'::jsonb);
    IF NOT v_tinha_pecas AND NOT v_alguma_prog THEN
      FOR j IN 1..array_length(v_f_vn, 1) LOOP
        IF coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(v_f_g[j]) AS ce), 0) > 0 THEN
          v_f_p[j] := v_f_g[j];
        END IF;
      END LOOP;
    END IF;
  END IF;

  -- (4) so a diferenca: apaga o que nao fica, atualiza o que mudou, insere o que e novo (conjunto igual = nenhuma DML)
  IF EXISTS (SELECT 1 FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo AND NOT (mg.id = ANY (v_manter))) THEN
    DELETE FROM public.modelo_grades WHERE modelo_id = _modelo AND NOT (id = ANY (v_manter));
  END IF;
  FOR j IN 1..coalesce(array_length(v_f_vn, 1), 0) LOOP
    IF v_f_oid[j] IS NULL THEN
      INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total, grades_programada)
      VALUES (_modelo, v_f_vn[j], v_f_g[j], v_f_t[j], v_f_p[j]);
    ELSIF (v_f_ovn[j], v_f_og[j], v_f_ot[j], v_f_op[j]) IS DISTINCT FROM (v_f_vn[j], v_f_g[j], v_f_t[j], v_f_p[j]) THEN
      UPDATE public.modelo_grades
         SET variante_numero = v_f_vn[j], grades = v_f_g[j], grade_total = v_f_t[j], grades_programada = v_f_p[j]
       WHERE id = v_f_oid[j];
    END IF;
  END LOOP;
  IF v_prop_mudou THEN
    UPDATE public.modelos SET proporcoes = _proporcoes WHERE id = _modelo AND proporcoes IS DISTINCT FROM _proporcoes;
  END IF;

  -- (5) re-deriva a copia do plano (stub na T2; T3 a implementa)
  v_avisos := public._e1_plano_derivar(_modelo);
  RETURN jsonb_build_object('refeitas', v_ref, 'avisos', coalesce(v_avisos, '[]'::jsonb));
END
$function$;

-- ======================================================================================================================================
-- 2) ACL das novas (REVOKE dos 3 + GRANT service_role)
-- ======================================================================================================================================
REVOKE ALL ON FUNCTION public._e1_plano_derivar(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_plano_derivar(uuid) TO service_role;
REVOKE ALL ON FUNCTION public._e1_card_ligar_forros(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_card_ligar_forros(uuid) TO service_role;
REVOKE ALL ON FUNCTION public._e1_t1_compactar(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_t1_compactar(uuid) TO service_role;
REVOKE ALL ON FUNCTION public._e1_grade_gravar(uuid,jsonb,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_grade_gravar(uuid,jsonb,jsonb,text) TO service_role;

-- ======================================================================================================================================
-- 3) OS 6 CORES REDEFINIDOS (texto DEPOIS; assinatura, DEFINER, search_path e ACL preservados pelo CREATE OR REPLACE)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._salvar_modelo_bom_core(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_user uuid := auth.uid();
  t jsonb;
  a jsonb;
  v_new_tid uuid;
  v_variante uuid;
  v_oc_link jsonb;
  v_idx int;
  v_gr_linhas jsonb;  -- [E1 T2] linhas da grade que vao a _e1_grade_gravar
  -- F5-3 Task 2: estado ANTERIOR por secao (capturado antes do delete-and-reinsert)
  v_aud_tec_antes jsonb;
  v_aud_avi_antes jsonb;
  v_aud_gr_antes jsonb;
  v_aud_diff jsonb;
  v_consumo_antes jsonb; v_loss_antes jsonb;  -- [Task 3] consumo/loss do BOM por numero|tipo ANTES do delete (preserva se o payload nao traz)
  v_consumo numeric; v_loss numeric;
BEGIN
  -- trava otimista (spec 2026-08-03)
  if _rev_base is not null then
    declare v_rev int;
    begin
      select rev into v_rev from public.modelos
        where id = _modelo_id and (tenant_id = public.get_user_tenant_id() or public.is_super_admin())
        for update;
      if v_rev is distinct from _rev_base then
        raise exception 'conflito_versao: o registro foi salvo por outra pessoa'
          using errcode = 'P0409';
      end if;
    end;
  end if;

  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT tenant_id INTO v_tenant FROM public.modelos WHERE id = _modelo_id;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Modelo não encontrado';
  END IF;

  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este modelo';
  END IF;

  -- [fechamento Task 3] custo fechado trava a composicao do custo (RPC de ficha, DEFINER - a trava mora DENTRO).
  -- Permite o aplicador de custo (GUC app.custo_sistema='on'); recusa escrita de usuario (auth.uid()) com custo fechado.
  PERFORM public._custo_fechado_barra(_modelo_id, true);

  -- [NOVO] Isolamento dos IDs aninhados: todos devem pertencer ao tenant do modelo.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    WHERE (tt->>'artigo_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.artigos x WHERE x.id=(tt->>'artigo_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Artigo de outra loja no BOM' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'variantes')='array' THEN tt->'variantes' ELSE '[]'::jsonb END) vv
    WHERE jsonb_typeof(vv) <> 'null' AND (vv#>>'{}') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id=(vv#>>'{}')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Variante de tecido de outra loja no BOM' USING ERRCODE='42501'; END IF;

  -- [casar variantes MULTI] cada elemento de 'complementas' agora é um ARRAY de
  -- uuids (variantes do Tecido 1 casadas com aquele slot). TODOS devem pertencer
  -- ao tenant do modelo — mesmo contrato dos demais ids aninhados. Um nível a
  -- mais de jsonb_array_elements: cc (o slot) é um array -> itera ce (cada uuid).
  -- cc não-array vira '[]' -> não itera (seguro; cobre payload legado escalar).
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'complementas')='array' THEN tt->'complementas' ELSE '[]'::jsonb END) cc
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(cc)='array' THEN cc ELSE '[]'::jsonb END) ce
    WHERE jsonb_typeof(ce) <> 'null' AND (ce#>>'{}') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id=(ce#>>'{}')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Variante complementar de outra loja no BOM' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'oc_links')='array' THEN tt->'oc_links' ELSE '[]'::jsonb END) ol
    WHERE (ol->>'variante_tecido_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id=(ol->>'variante_tecido_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Variante do vínculo de OC de outra loja no BOM' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'oc_links')='array' THEN tt->'oc_links' ELSE '[]'::jsonb END) ol
    WHERE (ol->>'oc_tecido_item_id') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.ocs_tecido_itens it
        JOIN public.ocs_tecido oc ON oc.id = it.oc_tecido_id
        WHERE it.id=(ol->>'oc_tecido_item_id')::uuid AND oc.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Item de OC de outra loja no vínculo do BOM' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_aviamentos)='array' THEN _aviamentos ELSE '[]'::jsonb END) aa
    WHERE (aa->>'aviamento_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.aviamentos x WHERE x.id=(aa->>'aviamento_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Aviamento de outra loja no BOM' USING ERRCODE='42501'; END IF;

  -- Variante de aviamento (opcional): tem de pertencer ao tenant E ao aviamento da MESMA linha.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_aviamentos)='array' THEN _aviamentos ELSE '[]'::jsonb END) aa
    WHERE (aa->>'variante_aviamento_id') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.variantes_aviamento va
        WHERE va.id = (aa->>'variante_aviamento_id')::uuid
          AND va.tenant_id = v_tenant
          AND va.aviamento_id = (aa->>'aviamento_id')::uuid)
  ) THEN RAISE EXCEPTION 'Variante de aviamento inválida (não pertence ao aviamento/loja) no BOM' USING ERRCODE='42501'; END IF;
  -- [/NOVO]

  -- F5-3 Task 2: fotografa o estado ANTERIOR das 3 secoes antes dos DELETE.
  SELECT jsonb_object_agg(numero::text||'|'||tipo,
                          jsonb_build_object('artigo', artigo_id::text, 'consumo', consumo, 'loss', loss_percent))
    INTO v_aud_tec_antes FROM public.modelo_tecidos WHERE modelo_id = _modelo_id;
  SELECT jsonb_object_agg(aviamento_id::text, consumo)
    INTO v_aud_avi_antes FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id;
  SELECT jsonb_object_agg(variante_numero::text, grades)
    INTO v_aud_gr_antes FROM public.modelo_grades WHERE modelo_id = _modelo_id;

  -- [Consumo CAD zerado - Task 3] consumo/loss ANTERIORES por numero|tipo: payload SEM consumo (chave ausente/nula) PRESERVA
  -- o que o BOM ja tinha (nunca grava 0 por falta de dado). Capturado ANTES do delete, como o v_aud_tec_antes.
  SELECT coalesce(jsonb_object_agg(numero::text||'|'||tipo, consumo), '{}'::jsonb),
         coalesce(jsonb_object_agg(numero::text||'|'||tipo, loss_percent), '{}'::jsonb)
    INTO v_consumo_antes, v_loss_antes FROM public.modelo_tecidos WHERE modelo_id = _modelo_id;

  -- [BLINDAGEM 1] snapshot do ESTADO ANTERIOR do BOM (antes de qualquer delete)
  PERFORM public._modelo_bom_snapshot(_modelo_id, 'dev_bom');

  DELETE FROM public.modelo_tecido_variantes
    WHERE modelo_tecido_id IN (SELECT id FROM public.modelo_tecidos WHERE modelo_id = _modelo_id);
  DELETE FROM public.modelo_tecido_oc_links WHERE modelo_id = _modelo_id;
  DELETE FROM public.modelo_tecidos WHERE modelo_id = _modelo_id;
  DELETE FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id;
  -- [E1 T2] a grade (modelo_grades) NAO e mais apagada aqui: a gravacao unica (_e1_grade_gravar, mais abaixo) escreve so a diferenca e preserva/captura a Programada.

  IF jsonb_typeof(_tecidos) = 'array' THEN
    FOR t IN SELECT value FROM jsonb_array_elements(COALESCE(_tecidos, '[]'::jsonb)) LOOP
      IF (t->>'artigo_id') IS NULL THEN CONTINUE; END IF;

      -- consumo/loss: valor do payload MANDA (inclusive 0 explicito); chave ausente/nula PRESERVA o anterior (ou 0 se nao havia)
      IF t ? 'consumo' AND (t->>'consumo') IS NOT NULL THEN
        v_consumo := COALESCE((t->>'consumo')::numeric, 0);
      ELSE
        v_consumo := COALESCE((v_consumo_antes ->> ((t->>'numero')||'|'||(t->>'tipo')))::numeric, 0);
      END IF;
      IF t ? 'loss_percent' AND (t->>'loss_percent') IS NOT NULL THEN
        v_loss := COALESCE((t->>'loss_percent')::numeric, 0);
      ELSE
        v_loss := COALESCE((v_loss_antes ->> ((t->>'numero')||'|'||(t->>'tipo')))::numeric, 0);
      END IF;

      INSERT INTO public.modelo_tecidos
        (modelo_id, artigo_id, numero, tipo, consumo, loss_percent, custo_previsto)
      VALUES
        (_modelo_id,
         (t->>'artigo_id')::uuid,
         (t->>'numero')::int,
         t->>'tipo',
         v_consumo,
         v_loss,
         COALESCE((t->>'custo_previsto')::numeric, 0))
      RETURNING id INTO v_new_tid;

      IF jsonb_typeof(t->'variantes') = 'array' THEN
        v_idx := 0;
        FOR v_variante IN
          SELECT CASE WHEN value::text = 'null' OR value IS NULL THEN NULL ELSE (value#>>'{}')::uuid END
          FROM jsonb_array_elements(t->'variantes')
        LOOP
          v_idx := v_idx + 1;
          IF v_variante IS NOT NULL THEN
            INSERT INTO public.modelo_tecido_variantes
              (modelo_tecido_id, variante_tecido_id, ordem, multiplicador, complementa_variante_ids)
            VALUES (v_new_tid, v_variante, v_idx,
              COALESCE(NULLIF(t->'multiplicadores'->>(v_idx-1), '')::numeric, 1),
              CASE WHEN jsonb_typeof(t->'complementas'->(v_idx-1))='array'
                THEN NULLIF(ARRAY(SELECT (e#>>'{}')::uuid
                             FROM jsonb_array_elements(t->'complementas'->(v_idx-1)) e
                             WHERE jsonb_typeof(e)<>'null' AND (e#>>'{}') IS NOT NULL),
                            '{}'::uuid[])
                ELSE NULL END);
          END IF;
        END LOOP;
      END IF;

      IF jsonb_typeof(t->'oc_links') = 'array' THEN
        FOR v_oc_link IN SELECT value FROM jsonb_array_elements(t->'oc_links') LOOP
          IF (v_oc_link->>'oc_tecido_item_id') IS NULL
             OR (v_oc_link->>'variante_tecido_id') IS NULL THEN
            CONTINUE;
          END IF;
          INSERT INTO public.modelo_tecido_oc_links
            (modelo_id, tipo, numero, ordem, variante_tecido_id, oc_tecido_item_id, quantidade_m, prioridade)
          VALUES
            (_modelo_id,
             t->>'tipo',
             (t->>'numero')::int,
             (v_oc_link->>'ordem')::int,
             (v_oc_link->>'variante_tecido_id')::uuid,
             (v_oc_link->>'oc_tecido_item_id')::uuid,
             COALESCE((v_oc_link->>'quantidade_m')::numeric, 0),
             COALESCE((v_oc_link->>'prioridade')::int, 1))
          ON CONFLICT (modelo_id, tipo, numero, ordem, oc_tecido_item_id)
          DO UPDATE SET
            quantidade_m = EXCLUDED.quantidade_m,
            prioridade = EXCLUDED.prioridade,
            variante_tecido_id = EXCLUDED.variante_tecido_id;
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  IF jsonb_typeof(_aviamentos) = 'array' THEN
    v_idx := 0;
    FOR a IN SELECT value FROM jsonb_array_elements(COALESCE(_aviamentos, '[]'::jsonb)) LOOP
      IF (a->>'aviamento_id') IS NULL THEN CONTINUE; END IF;
      v_idx := v_idx + 1;
      INSERT INTO public.modelo_aviamentos
        (modelo_id, aviamento_id, numero, consumo, loss_percent, custo_previsto, variante_aviamento_id)
      VALUES
        (_modelo_id,
         (a->>'aviamento_id')::uuid,
         COALESCE((a->>'numero')::int, v_idx),
         COALESCE((a->>'consumo')::numeric, 0),
         COALESCE((a->>'loss_percent')::numeric, 0),
         COALESCE((a->>'custo_previsto')::numeric, 0),
         NULLIF(a->>'variante_aviamento_id','')::uuid);
    END LOOP;
  END IF;

  -- [E1 T2] grade do card = UMA gravacao so (_e1_grade_gravar): total = soma dos tamanhos, Programada preservada por variante (e capturada), so a diferenca e
  -- escrita (conjunto igual = nenhuma DML). Planejamento = modo TAMANHOS, 'recusa': linha MUDADA que nao fecha da P0001 grade_nao_fecha; a legada intocada passa.
  -- `_grades` ausente/nao-lista = lista vazia (como o DELETE + loop de antes: a grade do card some).
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'variante_numero', (x.value ->> 'variante_numero')::integer,
           'grade_total', x.value -> 'grade_total',
           'grades', CASE WHEN jsonb_typeof(x.value -> 'grades') = 'object' THEN x.value -> 'grades' ELSE '{}'::jsonb END)
         ORDER BY x.ord), '[]'::jsonb)
    INTO v_gr_linhas
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_grades) = 'array' THEN _grades ELSE '[]'::jsonb END) WITH ORDINALITY AS x(value, ord);
  PERFORM public._e1_grade_gravar(_modelo_id, v_gr_linhas, NULL, 'recusa');

  -- F5-3 Task 2: monta o DIFF RESUMIDO por secao e grava 1 evento por secao (so se mudou).
  -- Protegido: a montagem NUNCA pode derrubar o Salvar (o helper ja engole, mas o diff tambem).
  BEGIN
    -- Tecidos: por (numero,tipo) -> artigo (nome)/consumo/loss
    WITH antes AS (SELECT COALESCE(v_aud_tec_antes, '{}'::jsonb) m),
         depois AS (
           SELECT COALESCE(jsonb_object_agg(numero::text||'|'||tipo,
                     jsonb_build_object('artigo', artigo_id::text, 'consumo', consumo, 'loss', loss_percent)), '{}'::jsonb) m
           FROM public.modelo_tecidos WHERE modelo_id = _modelo_id),
         chaves AS (SELECT DISTINCT k FROM antes a, depois d, jsonb_object_keys(a.m || d.m) k),
         linhas AS (
           SELECT
             CASE lower(split_part(k,'|',2)) WHEN 'tecido' THEN 'Tecido' WHEN 'forro' THEN 'Forro'
                  WHEN 'entretela' THEN 'Entretela' ELSE initcap(split_part(k,'|',2)) END || ' ' || split_part(k,'|',1) AS rot,
             (SELECT m->k FROM antes) ja, (SELECT m->k FROM depois) jd
           FROM chaves)
    SELECT jsonb_strip_nulls(jsonb_object_agg(kk, vv)) INTO v_aud_diff FROM (
      SELECT rot||' · artigo' kk,
             jsonb_build_object('de', (SELECT nome FROM public.artigos WHERE id = (ja->>'artigo')::uuid),
                                'para', (SELECT nome FROM public.artigos WHERE id = (jd->>'artigo')::uuid)) vv
        FROM linhas WHERE (ja->>'artigo') IS DISTINCT FROM (jd->>'artigo')
      UNION ALL
      SELECT rot||' · consumo' kk, jsonb_build_object('de', (ja->>'consumo')::numeric, 'para', (jd->>'consumo')::numeric) vv
        FROM linhas WHERE (ja->>'consumo') IS DISTINCT FROM (jd->>'consumo')
      UNION ALL
      SELECT rot||' · perda (%)' kk, jsonb_build_object('de', (ja->>'loss')::numeric, 'para', (jd->>'loss')::numeric) vv
        FROM linhas WHERE (ja->>'loss') IS DISTINCT FROM (jd->>'loss')
    ) s;
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Tecidos', 'modelo_tecidos', v_aud_diff);

    -- Aviamentos: por aviamento_id -> consumo
    WITH antes AS (SELECT COALESCE(v_aud_avi_antes, '{}'::jsonb) m),
         depois AS (SELECT COALESCE(jsonb_object_agg(aviamento_id::text, consumo), '{}'::jsonb) m
                    FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id),
         chaves AS (SELECT DISTINCT k FROM antes a, depois d, jsonb_object_keys(a.m || d.m) k)
    SELECT jsonb_strip_nulls(jsonb_object_agg(
             'Aviamento ' || COALESCE((SELECT codigo_nome FROM public.aviamentos WHERE id = k::uuid), left(k,8)) || ' · consumo',
             jsonb_build_object('de', (SELECT (m->k)::numeric FROM antes), 'para', (SELECT (m->k)::numeric FROM depois))))
      INTO v_aud_diff FROM chaves
     WHERE (SELECT m->>k FROM antes) IS DISTINCT FROM (SELECT m->>k FROM depois);
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Aviamentos', 'modelo_aviamentos', v_aud_diff);

    -- Grade: por variante_numero/tamanho -> quantidade
    WITH antes AS (SELECT COALESCE(v_aud_gr_antes, '{}'::jsonb) m),
         depois AS (SELECT COALESCE(jsonb_object_agg(variante_numero::text, grades), '{}'::jsonb) m
                    FROM public.modelo_grades WHERE modelo_id = _modelo_id),
         vns AS (SELECT DISTINCT k vn FROM antes a, depois d, jsonb_object_keys(a.m || d.m) k),
         pares AS (
           SELECT vn, tam FROM vns
           CROSS JOIN LATERAL (
             SELECT DISTINCT kk tam FROM (
               SELECT jsonb_object_keys(COALESCE((SELECT m->vn FROM antes), '{}'::jsonb)) kk
               UNION SELECT jsonb_object_keys(COALESCE((SELECT m->vn FROM depois), '{}'::jsonb))
             ) t
           ) tt)
    SELECT jsonb_strip_nulls(jsonb_object_agg(
             'Grade v' || vn || ' ' || CASE WHEN position('|' in tam) > 0 THEN split_part(tam,'|',2) ELSE tam END,
             jsonb_build_object(
               'de',   NULLIF((SELECT m->vn->>tam FROM antes), '')::numeric,
               'para', NULLIF((SELECT m->vn->>tam FROM depois), '')::numeric)))
      INTO v_aud_diff FROM pares
     WHERE NULLIF((SELECT m->vn->>tam FROM antes), '')::numeric
       IS DISTINCT FROM NULLIF((SELECT m->vn->>tam FROM depois), '')::numeric;
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Grade', 'modelo_grades', v_aud_diff);
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o Salvar
  END;

  -- [E1 T2, R5] o BOM que acabou de ser gravado liga o forro/Tecido 2 (casamento automatico pela cor base, so cores reais do T1) e re-deriva a copia do plano;
  -- a 2a derivacao (a 1a e a do fim de _e1_grade_gravar) nao escreve nada se nada mudou.
  PERFORM public._e1_card_ligar_forros(_modelo_id);
  PERFORM public._e1_plano_derivar(_modelo_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public._salvar_cad_completo_core(_modelo_id uuid, _tecidos jsonb, _grades jsonb, _aviamentos jsonb, _etiquetas jsonb, _proporcoes jsonb, _observacoes_molde text, _data_previsao_corte date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_user uuid := auth.uid();
  v_cad_id uuid;
  v_new_tid uuid;
  t jsonb;
  v jsonb;
  a jsonb;
  e jsonb;
  v_mg record;
  v_gr_linhas jsonb;  -- [E1 T2] linhas da grade que vao a _e1_grade_gravar
  v_cq_confirmado boolean := false;
  v_reais jsonb := '{}'::jsonb;
  v_key text;
  v_has_grades boolean := (jsonb_typeof(_grades) = 'array' AND jsonb_array_length(_grades) > 0);
  -- F5-3 Task 2: estado ANTERIOR dos campos editaveis do CAD (antes do delete-and-reinsert)
  v_aud_tf_antes jsonb;     -- tamanho_folha por numero|tipo
  v_aud_var_antes jsonb;    -- quantidade_folhas/metragem_planejada por numero|tipo|ordem
  v_aud_molde_antes text;
  v_aud_diff jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT tenant_id INTO v_tenant FROM public.modelos WHERE id = _modelo_id;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Modelo não encontrado';
  END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este modelo';
  END IF;

  -- [fechamento Task 3] custo fechado BARRA o CAD de mexer no consumo (decisao do dono) - SEM bypass de sistema aqui.
  PERFORM public._custo_fechado_barra(_modelo_id, false);

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    WHERE (tt->>'artigo_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.artigos x WHERE x.id=(tt->>'artigo_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Artigo de outra loja no CAD' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'variantes')='array' THEN tt->'variantes' ELSE '[]'::jsonb END) vv
    WHERE (vv->>'variante_tecido_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id=(vv->>'variante_tecido_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Variante de tecido de outra loja no CAD' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_aviamentos)='array' THEN _aviamentos ELSE '[]'::jsonb END) aa
    WHERE (aa->>'aviamento_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.aviamentos x WHERE x.id=(aa->>'aviamento_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Aviamento de outra loja no CAD' USING ERRCODE='42501'; END IF;

  -- Variante de aviamento (opcional): tem de pertencer ao tenant E ao aviamento da MESMA linha.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_aviamentos)='array' THEN _aviamentos ELSE '[]'::jsonb END) aa
    WHERE (aa->>'variante_aviamento_id') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.variantes_aviamento va
        WHERE va.id = (aa->>'variante_aviamento_id')::uuid
          AND va.tenant_id = v_tenant
          AND va.aviamento_id = (aa->>'aviamento_id')::uuid)
  ) THEN RAISE EXCEPTION 'Variante de aviamento inválida (não pertence ao aviamento/loja) no CAD' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_etiquetas)='array' THEN _etiquetas ELSE '[]'::jsonb END) ee
    WHERE (ee->>'etiqueta_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.etiquetas x WHERE x.id=(ee->>'etiqueta_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Etiqueta de outra loja no CAD' USING ERRCODE='42501'; END IF;

  SELECT id INTO v_cad_id FROM public.cad WHERE modelo_id = _modelo_id;
  IF v_cad_id IS NULL THEN
    -- [seg s1 M2] CAD so nasce depois da Ordem de Criacao (a tela ja nao cria - D2 da F3.3): CAD sem Ordem deixava o card
    -- impossivel de excluir (FK cad.modelo_id NO ACTION). ASCII (tela: erro-mensagem.ts).
    IF NOT coalesce((SELECT m.ordem_criacao_enviada FROM public.modelos m WHERE m.id = _modelo_id), false) THEN
      RAISE EXCEPTION 'cad_sem_ordem: envie a Ordem de Criacao antes de gravar o CAD' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.cad (modelo_id, status_corte)
    VALUES (_modelo_id, 'pendente')
    RETURNING id INTO v_cad_id;
  END IF;

  -- F5-3 Task 2: fotografa os campos editaveis do CAD antes do delete-and-reinsert.
  SELECT jsonb_object_agg(numero::text||'|'||tipo, tamanho_folha)
    INTO v_aud_tf_antes FROM public.cad_tecidos WHERE cad_id = v_cad_id;
  SELECT jsonb_object_agg(ct.numero::text||'|'||ct.tipo||'|'||ctv.ordem::text,
                          jsonb_build_object('qf', ctv.quantidade_folhas, 'mp', ctv.metragem_planejada))
    INTO v_aud_var_antes
    FROM public.cad_tecido_variantes ctv
    JOIN public.cad_tecidos ct ON ct.id = ctv.cad_tecido_id
   WHERE ct.cad_id = v_cad_id;
  SELECT observacoes_molde INTO v_aud_molde_antes FROM public.cad WHERE id = v_cad_id;

  DELETE FROM public.cad_tecidos WHERE cad_id = v_cad_id;          -- cascateia variantes
  DELETE FROM public.cad_aviamentos WHERE cad_id = v_cad_id;
  DELETE FROM public.cad_etiquetas WHERE cad_id = v_cad_id;

  IF v_has_grades THEN
    SELECT EXISTS(SELECT 1 FROM public.controle_qualidade q
                  WHERE q.cad_id = v_cad_id AND q.status = 'confirmado')
      INTO v_cq_confirmado;
    IF v_cq_confirmado THEN
      SELECT COALESCE(jsonb_object_agg(
               cg.variante_numero::text,
               jsonb_build_object('gr', cg.grades_reais, 'gt', cg.grade_total_real)
             ), '{}'::jsonb)
        INTO v_reais
        FROM public.cad_grades cg
       WHERE cg.cad_id = v_cad_id;
    END IF;

    DELETE FROM public.cad_grades WHERE cad_id = v_cad_id;

    -- [E1 T2] a grade do CARD (modelo_grades) e gravada pela gravacao UNICA (so a diferenca; total = soma; Programada preservada/capturada; `_proporcoes` = o parametro).
    -- Modo TAMANHOS, 'recusa': linha MUDADA que nao fecha da P0001 grade_nao_fecha; a legada intocada passa. Linha sem peca nao e gravada.
    SELECT coalesce(jsonb_agg(jsonb_build_object(
           'variante_numero', (x.value ->> 'variante_numero')::integer,
           'grade_total', x.value -> 'grade_total',
           'grades', CASE WHEN jsonb_typeof(x.value -> 'grades') = 'object' THEN x.value -> 'grades' ELSE '{}'::jsonb END)
         ORDER BY x.ord), '[]'::jsonb)
    INTO v_gr_linhas
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_grades) = 'array' THEN _grades ELSE '[]'::jsonb END) WITH ORDINALITY AS x(value, ord);
    PERFORM public._e1_grade_gravar(_modelo_id, v_gr_linhas, _proporcoes, 'recusa');

    -- as cad_grades PLANEJADAS copiam o RESULTADO da gravacao (as linhas que ficaram no card), com a Grade Real preservada se o CQ ja esta confirmado
    FOR v_mg IN SELECT mg.variante_numero, mg.grades, mg.grade_total FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo_id ORDER BY mg.variante_numero LOOP
      v_key := v_mg.variante_numero::text;

      INSERT INTO public.cad_grades
        (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
      VALUES (v_cad_id, v_mg.variante_numero, v_mg.grades,
              CASE WHEN v_cq_confirmado AND v_reais ? v_key THEN v_reais->v_key->'gr' ELSE v_mg.grades END,
              COALESCE(v_mg.grade_total, 0),
              CASE WHEN v_cq_confirmado AND v_reais ? v_key THEN COALESCE((v_reais->v_key->>'gt')::int, 0) ELSE COALESCE(v_mg.grade_total, 0) END);
    END LOOP;

    IF v_cq_confirmado THEN
      FOR v_key IN SELECT jsonb_object_keys(v_reais) LOOP
        IF NOT EXISTS (SELECT 1 FROM public.cad_grades WHERE cad_id = v_cad_id AND variante_numero = v_key::int) THEN
          INSERT INTO public.cad_grades
            (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
          VALUES (v_cad_id, v_key::int, '{}'::jsonb, v_reais->v_key->'gr', 0, COALESCE((v_reais->v_key->>'gt')::int, 0));
        END IF;
      END LOOP;
    END IF;
  END IF;

  -- Tecidos + variantes
  IF jsonb_typeof(_tecidos) = 'array' THEN
    FOR t IN SELECT value FROM jsonb_array_elements(COALESCE(_tecidos, '[]'::jsonb)) LOOP
      INSERT INTO public.cad_tecidos
        (cad_id, artigo_id, numero, tipo, consumo_cad, loss_percent_cad, custo_cad, tamanho_folha)
      VALUES
        (v_cad_id, (t->>'artigo_id')::uuid, (t->>'numero')::int, COALESCE(t->>'tipo', 'tecido'),
         COALESCE((t->>'consumo_cad')::numeric, 0), COALESCE((t->>'loss_percent_cad')::numeric, 0),
         COALESCE((t->>'custo_cad')::numeric, 0), COALESCE((t->>'tamanho_folha')::numeric, 0))
      RETURNING id INTO v_new_tid;

      IF jsonb_typeof(t->'variantes') = 'array' THEN
        FOR v IN SELECT value FROM jsonb_array_elements(t->'variantes') LOOP
          INSERT INTO public.cad_tecido_variantes
            (cad_tecido_id, variante_tecido_id, ordem, multiplicador, quantidade_folhas, metragem_planejada, metragem_enviada)
          VALUES
            (v_new_tid, (v->>'variante_tecido_id')::uuid, (v->>'ordem')::int,
             COALESCE(NULLIF(v->>'multiplicador','')::numeric, 1), COALESCE((v->>'quantidade_folhas')::numeric, 0),
             COALESCE((v->>'metragem_planejada')::numeric, 0), COALESCE((v->>'metragem_enviada')::numeric, 0));
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  -- Poda variantes DELETADAS (não estão mais no tecido-1) de cad_grades/cq/direcionamento e a
  -- baixa de estoque órfã. Helper compartilhado (localiza mudanças futuras da poda).
  PERFORM public._poda_variantes_cad(v_cad_id, _modelo_id);

  -- [E1 T2] a gravacao unica da grade (acima) ja escreveu `_proporcoes` quando mudou; aqui so o que ainda difere (IS DISTINCT FROM: sem escrita a toa) - segue valendo
  -- quando `_grades` vem vazio (a gravacao unica nem roda) e quando `_proporcoes` e NULL (vira {} como sempre).
  UPDATE public.modelos SET proporcoes = COALESCE(_proporcoes, '{}'::jsonb) WHERE id = _modelo_id AND proporcoes IS DISTINCT FROM COALESCE(_proporcoes, '{}'::jsonb);

  IF jsonb_typeof(_aviamentos) = 'array' THEN
    FOR a IN SELECT value FROM jsonb_array_elements(COALESCE(_aviamentos, '[]'::jsonb)) LOOP
      INSERT INTO public.cad_aviamentos (cad_id, aviamento_id, numero, consumo, quantidade_enviar, quantidade_separar, variante_aviamento_id)
      VALUES (v_cad_id, (a->>'aviamento_id')::uuid, (a->>'numero')::int, COALESCE((a->>'consumo')::numeric, 0),
              COALESCE((a->>'quantidade_enviar')::numeric, 0), COALESCE((a->>'quantidade_separar')::numeric, 0),
              NULLIF(a->>'variante_aviamento_id','')::uuid);
    END LOOP;
  END IF;

  IF jsonb_typeof(_etiquetas) = 'array' THEN
    FOR e IN SELECT value FROM jsonb_array_elements(COALESCE(_etiquetas, '[]'::jsonb)) LOOP
      INSERT INTO public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho)
      VALUES (v_cad_id, (e->>'etiqueta_id')::uuid, NULLIF(e->>'cor_id','')::uuid, COALESCE((e->>'consumo')::numeric, 0),
              COALESCE((e->>'quantidade_planejada')::numeric, 0), COALESCE((e->>'quantidade_enviar')::numeric, 0),
              COALESCE(e->'enviar_por_tamanho', '{}'::jsonb));
    END LOOP;
  END IF;

  UPDATE public.cad
     SET observacoes_molde = _observacoes_molde,
         data_previsao_corte = COALESCE(_data_previsao_corte, data_previsao_corte)
   WHERE id = v_cad_id;

  -- [Consumo CAD zerado - Task 3] Back-sync CAD->BOM CONDICIONAL: so reflete no BOM o que foi PREENCHIDO no CAD
  -- (consumo_cad > 0). consumo_cad 0 = nao preenchido = NAO escreve no BOM (salvar CAD vazio NAO zera o BOM/Plan).
  -- O %loss so reflete quando o loss do CAD > 0; senao PRESERVA o do BOM (decisao do dono 03/dez: preencher so o
  -- consumo no CAD, com loss_cad 0, NAO pode zerar o loss que o BOM ja tinha).
  UPDATE public.modelo_tecidos mt
     SET consumo = ct.consumo_cad,
         loss_percent = CASE WHEN ct.loss_percent_cad > 0 THEN ct.loss_percent_cad ELSE mt.loss_percent END
    FROM public.cad_tecidos ct
   WHERE ct.cad_id = v_cad_id AND mt.modelo_id = _modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero
     AND ct.consumo_cad > 0;

  -- [Consumo CAD zerado - Task 3, Etapa 2c] Reflexo DESCE ao Plan. Tecido: o slot daquele modelo acompanha o consumo
  -- preenchido no CAD (SO consumo_cad > 0; consumo 0 nao cascateia para o Plan). Loja sem slot = 0 linhas (no-op).
  UPDATE public.plan_tecido_materiais pm
     SET consumo = ct.consumo_cad
    FROM public.cad_tecidos ct
    JOIN public.plan_tecido_slots s ON s.modelo_id = _modelo_id AND s.tenant_id = v_tenant
   WHERE ct.cad_id = v_cad_id AND pm.slot_id = s.id AND pm.tipo = ct.tipo AND pm.numero = ct.numero
     AND ct.consumo_cad > 0;

  -- F5-3 Task 2: DIFF RESUMIDO do CAD (campos editaveis). Protegido: nunca derruba o Salvar.
  BEGIN
    WITH
    tf AS (  -- tamanho_folha por numero|tipo
      SELECT COALESCE(v_aud_tf_antes, '{}'::jsonb) ant,
             (SELECT COALESCE(jsonb_object_agg(numero::text||'|'||tipo, tamanho_folha), '{}'::jsonb)
                FROM public.cad_tecidos WHERE cad_id = v_cad_id) dep),
    tfk AS (SELECT DISTINCT k FROM tf, jsonb_object_keys(tf.ant || tf.dep) k),
    tfd AS (
      SELECT 'Tecido '||split_part(k,'|',1)||' · tamanho da folha' rot,
             NULLIF((SELECT ant->>k FROM tf), '')::numeric de,
             NULLIF((SELECT dep->>k FROM tf), '')::numeric para
        FROM tfk),
    var AS (  -- quantidade_folhas / metragem_planejada por numero|tipo|ordem
      SELECT COALESCE(v_aud_var_antes, '{}'::jsonb) ant,
             (SELECT COALESCE(jsonb_object_agg(ct.numero::text||'|'||ct.tipo||'|'||ctv.ordem::text,
                        jsonb_build_object('qf', ctv.quantidade_folhas, 'mp', ctv.metragem_planejada)), '{}'::jsonb)
                FROM public.cad_tecido_variantes ctv
                JOIN public.cad_tecidos ct ON ct.id = ctv.cad_tecido_id
               WHERE ct.cad_id = v_cad_id) dep),
    vark AS (SELECT DISTINCT k FROM var, jsonb_object_keys(var.ant || var.dep) k),
    vard AS (
      SELECT 'Tecido '||split_part(k,'|',1)||' v'||split_part(k,'|',3) rot,
             (SELECT ant->k FROM var) ja, (SELECT dep->k FROM var) jd
        FROM vark)
    SELECT jsonb_strip_nulls(jsonb_object_agg(kk, vv)) INTO v_aud_diff FROM (
      SELECT rot kk, jsonb_build_object('de', de, 'para', para) vv FROM tfd WHERE de IS DISTINCT FROM para
      UNION ALL
      SELECT rot||' · qtd folhas' kk, jsonb_build_object('de', (ja->>'qf')::numeric, 'para', (jd->>'qf')::numeric) vv
        FROM vard WHERE (ja->>'qf') IS DISTINCT FROM (jd->>'qf')
      UNION ALL
      SELECT rot||' · metragem planejada' kk, jsonb_build_object('de', (ja->>'mp')::numeric, 'para', (jd->>'mp')::numeric) vv
        FROM vard WHERE (ja->>'mp') IS DISTINCT FROM (jd->>'mp')
    ) s;
    IF _observacoes_molde IS DISTINCT FROM v_aud_molde_antes THEN
      v_aud_diff := COALESCE(v_aud_diff, '{}'::jsonb)
        || jsonb_build_object('Observações do molde', jsonb_build_object('de', v_aud_molde_antes, 'para', _observacoes_molde));
    END IF;
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'CAD', 'cad', v_aud_diff);
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o Salvar
  END;

  -- [E1 T2, R5] o Salvar do CAD tambem liga o forro/Tecido 2 no card e re-deriva a copia do plano (2a chamada na mesma txn = nenhuma escrita)
  PERFORM public._e1_card_ligar_forros(_modelo_id);
  PERFORM public._e1_plano_derivar(_modelo_id);

  RETURN v_cad_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public._salvar_grade_revenda_core(_modelo_id uuid, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_user uuid := auth.uid();
  v_gr_linhas jsonb;  -- [E1 T2] linhas da grade que vao a _e1_grade_gravar
  -- F5-3 Task 3: estado ANTERIOR da grade (variante_numero -> tamanho -> qtd) para o evento "Grade (revenda)"
  v_aud_antes jsonb; v_aud_ok boolean := false; v_aud_diff jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  -- trava otimista (molde salvar_modelo_bom / spec 2026-08-03)
  if _rev_base is not null then
    declare v_rev int;
    begin
      select rev into v_rev from public.modelos
        where id = _modelo_id and (tenant_id = public.get_user_tenant_id() or public.is_super_admin())
        for update;
      if v_rev is distinct from _rev_base then
        raise exception 'conflito_versao: o registro foi salvo por outra pessoa'
          using errcode = 'P0409';
      end if;
    end;
  end if;

  SELECT tenant_id, origem INTO v_tenant, v_origem FROM public.modelos WHERE id = _modelo_id;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Modelo não encontrado';
  END IF;

  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este modelo';
  END IF;

  IF v_origem IS DISTINCT FROM 'revenda' THEN
    RAISE EXCEPTION 'Este modelo não é de Revenda (Produto Acabado) — grade cor×tamanho não se aplica.' USING ERRCODE='P0001';
  END IF;

  -- [fechamento Task 8] custo fechado trava a grade da revenda (entra na composicao do custo via insumo-por-tamanho).
  -- Recusa escrita de usuario (auth.uid()); o aplicador de custo (GUC app.custo_sistema='on') passa (permite_sistema=true).
  PERFORM public._custo_fechado_barra(_modelo_id, true);

  -- F5-3 Task 3: fotografa a grade ANTES do delete-and-reinsert. Falha na captura = sem evento.
  BEGIN
    SELECT COALESCE(jsonb_object_agg(variante_numero::text, grades), '{}'::jsonb)
      INTO v_aud_antes FROM public.modelo_grades WHERE modelo_id = _modelo_id;
    v_aud_ok := true;
  EXCEPTION WHEN OTHERS THEN
    v_aud_ok := false;
  END;

  -- [E1 T2] a grade do comprado = a gravacao UNICA (so a diferenca; total = soma; Programada preservada). Revenda = modo TAMANHOS, 'recusa': linha MUDADA que nao fecha
  -- da P0001 grade_nao_fecha. Sem conta unica nem 'fora da proporcao' aqui (so card interno; a chave 'UN' do acessorio nao tem proporcao) e sem captura da Programada.
  -- `_grades` ausente/nao-lista = lista vazia (como o DELETE + loop de antes: a grade some).
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'variante_numero', (x.value ->> 'variante_numero')::integer,
           'grade_total', x.value -> 'grade_total',
           'grades', CASE WHEN jsonb_typeof(x.value -> 'grades') = 'object' THEN x.value -> 'grades' ELSE '{}'::jsonb END)
         ORDER BY x.ord), '[]'::jsonb)
    INTO v_gr_linhas
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_grades) = 'array' THEN _grades ELSE '[]'::jsonb END) WITH ORDINALITY AS x(value, ord);
  PERFORM public._e1_grade_gravar(_modelo_id, v_gr_linhas, NULL, 'recusa');
  -- F5-3 Task 3: 1 evento "Grade (revenda)": diff por (variante, tamanho). Ausente = 0. Protegido: nunca derruba o Salvar.
  BEGIN
    IF v_aud_ok THEN
      WITH antes AS (SELECT COALESCE(v_aud_antes, '{}'::jsonb) m),
           depois AS (SELECT COALESCE(jsonb_object_agg(variante_numero::text, grades), '{}'::jsonb) m
                      FROM public.modelo_grades WHERE modelo_id = _modelo_id),
           vns AS (SELECT DISTINCT k vn FROM antes a, depois d, jsonb_object_keys(a.m || d.m) k),
           pares AS (
             SELECT vn, tam FROM vns
             CROSS JOIN LATERAL (
               SELECT DISTINCT kk tam FROM (
                 SELECT jsonb_object_keys(COALESCE((SELECT m->vn FROM antes), '{}'::jsonb)) kk
                 UNION SELECT jsonb_object_keys(COALESCE((SELECT m->vn FROM depois), '{}'::jsonb))
               ) t
             ) tt)
      SELECT jsonb_object_agg(
               'v' || vn || ' ' || CASE WHEN position('|' in tam) > 0 THEN split_part(tam,'|',2) ELSE tam END,
               jsonb_build_object(
                 'de',   COALESCE(NULLIF((SELECT m->vn->>tam FROM antes), '')::numeric, 0),
                 'para', COALESCE(NULLIF((SELECT m->vn->>tam FROM depois), '')::numeric, 0)))
        INTO v_aud_diff FROM pares
       WHERE COALESCE(NULLIF((SELECT m->vn->>tam FROM antes), '')::numeric, 0)
         IS DISTINCT FROM COALESCE(NULLIF((SELECT m->vn->>tam FROM depois), '')::numeric, 0);
      PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Grade (revenda)', 'modelo_grades', v_aud_diff);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o Salvar
  END;
END
$function$;

CREATE OR REPLACE FUNCTION public._replicar_cards_plan_tecido_core(_tenant uuid, _destino_colecao_id uuid, _destino_subcolecao_id uuid, _modelo_ids uuid[], _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_sub_nome text; v_col_nome text; v_mes uuid; v_ano uuid;
  v_plan uuid; v_sub_pt uuid; v_rev int;
  v_root uuid; v_versao int; v_novo uuid; v_slot uuid; v_slot_idx int; v_ln uuid;
  o record; mt_old record; v_novo_mt uuid; v_out jsonb := '[]'::jsonb;
begin
  -- (0) Guardas de tenant/destino.
  if _tenant is null or _tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inválida.' using errcode = '42501';
  end if;
  if (select tenant_id from colecoes where id = _destino_colecao_id) is distinct from _tenant then
    raise exception 'Coleção de destino de outra loja.' using errcode = '42501';
  end if;
  if _destino_subcolecao_id is not null then
    select nome into v_sub_nome from colecao_subcolecoes
      where id = _destino_subcolecao_id and colecao_id = _destino_colecao_id and tenant_id = _tenant;
    if v_sub_nome is null then
      raise exception 'Subcoleção de destino inválida.' using errcode = '42501';
    end if;
  end if;
  -- nome da coleção destino p/ a coluna TEXTO `modelos.colecao` (o card lê isso) + mes/ano.
  select nome, mes_id, ano_id into v_col_nome, v_mes, v_ano from colecoes where id = _destino_colecao_id;

  if exists (select 1 from modelos where id = any(_modelo_ids) and tenant_id = _tenant and origem = 'revenda') then
    raise exception 'Replicar cards de revenda ainda não é suportado.' using errcode = 'P0001';
  end if;

  -- (1) [E1 T3 ruling 29] Trava da coleção DESTINO SEMPRE, ANTES de tocar plan_tecido (mesma ordem do Salvar do Plan. Tecido e da derivação: colecoes -> plan_tecido;
  -- o gatilho trg_colab_bump faz UPDATE colecoes depois de cada escrita em plan_tecido, então travar só depois = ordem inversa = deadlock). Só a COMPARAÇÃO do rev
  -- (trava otimista) continua condicional: o front só conhece o rev quando destino == coleção aberta.
  select plan_rev into v_rev from colecoes where id = _destino_colecao_id for update;
  if _rev_base is not null and coalesce(v_rev, 0) is distinct from _rev_base then
    raise exception 'conflito_versao: o registro foi salvo por outra pessoa' using errcode = 'P0409';
  end if;

  -- (2) Garante plan_tecido + subcoleção-do-plano no DESTINO.
  insert into plan_tecido (colecao_id) values (_destino_colecao_id)
    on conflict (colecao_id) do update set updated_at = now()
    returning id into v_plan;

  if _destino_subcolecao_id is not null then
    insert into plan_tecido_subcolecoes (plan_id, subcolecao_id, ordem)
    values (v_plan, _destino_subcolecao_id,
            coalesce((select ordem from colecao_subcolecoes where id = _destino_subcolecao_id), 0))
    on conflict (plan_id, subcolecao_id) do update set ordem = excluded.ordem
    returning id into v_sub_pt;
  else
    select id into v_sub_pt from plan_tecido_subcolecoes
      where plan_id = v_plan and subcolecao_id is null limit 1;
    if v_sub_pt is null then
      insert into plan_tecido_subcolecoes (plan_id, subcolecao_id, ordem)
      values (v_plan, null, 0) returning id into v_sub_pt;
    end if;
  end if;

  -- (3) Por modelo origem.
  for o in select * from modelos where id = any(_modelo_ids) and tenant_id = _tenant for update loop
    v_root := coalesce(o.modelo_base_id, o.id);
    select coalesce(max(versao), 1) + 1 into v_versao
      from modelos where (id = v_root or modelo_base_id = v_root) and tenant_id = _tenant;

    -- Modelo novo: escalares + colecao TEXTO (v3) + custos stored (v3) + semana herdada.
    -- REF do original MANTIDA (copia ref/ref_auto — regra do dono; o card nasce
    -- ordem_criacao_enviada=false, então fn_modelo_ref_auto não sobrescreve).
    -- [preco-versao v1] P-150 A/P-155 B: título e preço anterior nascem AUTOMÁTICOS (herdam da maior versão existente)
    insert into modelos (
      tenant_id, nome, colecao, colecao_id, subcolecao, mes_id, ano_id,
      linha_id, categoria_principal_id, categoria_secundaria_id, subcategoria1_id, subcategoria2_id,
      estilista_id, modelista_id, piloteiro1_id, piloteiro2_id, piloteiro3_id,
      preco_venda, preco_atacado, markup_editado, proporcoes, custos_adicionais, custo_simulado,
      custo_terceirizados_previsto, custo_peca_previsto, custo_tecido_total, custo_forro_total,
      custo_entretela_total, custo_aviamento_total,
      observacoes_tecnicas, observacoes_gerais, observacoes_mao_obra,
      fotos_modelo, fotos_referencia, croqui_url, desenho_tecnico_url, tecidos_planejados,
      origem, status_planejamento, ordem_criacao_enviada, lancado, data_lancamento, semana,
      versao, modelo_base_id, mix_id, ref, ref_auto, descricao_produto, peso_kg, comprimento_cm, largura_cm, altura_cm, titulo_pagina, ncm, preco_anterior, tamanho_tipo
    ) values (
      _tenant, o.nome, v_col_nome, _destino_colecao_id, v_sub_nome, v_mes, v_ano,
      o.linha_id, o.categoria_principal_id, o.categoria_secundaria_id, o.subcategoria1_id, o.subcategoria2_id,
      o.estilista_id, o.modelista_id, o.piloteiro1_id, o.piloteiro2_id, o.piloteiro3_id,
      o.preco_venda, o.preco_atacado, o.markup_editado, o.proporcoes, o.custos_adicionais, coalesce(o.custo_simulado, '{}'::jsonb),
      o.custo_terceirizados_previsto, o.custo_peca_previsto, o.custo_tecido_total, o.custo_forro_total,
      o.custo_entretela_total, o.custo_aviamento_total,
      o.observacoes_tecnicas, o.observacoes_gerais, o.observacoes_mao_obra,
      o.fotos_modelo, o.fotos_referencia, o.croqui_url, o.desenho_tecnico_url, o.tecidos_planejados,
      'interno', 'em_planejamento', false, false, o.data_lancamento, o.semana,
      v_versao, v_root, o.mix_id, o.ref, o.ref_auto, o.descricao_produto, o.peso_kg, o.comprimento_cm, o.largura_cm, o.altura_cm, NULL, CASE WHEN regexp_replace(o.ncm, '[^0-9]', '', 'g') ~ '^[0-9]{8}$' THEN regexp_replace(o.ncm, '[^0-9]', '', 'g') END, NULL, o.tamanho_tipo
    ) returning id into v_novo;

    -- BOM PROFUNDO. Tecido/forro/entretela + variantes BLOCO-A-BLOCO (loop por bloco de origem).
    for mt_old in select * from modelo_tecidos where modelo_id = o.id order by numero, tipo, id loop
      insert into modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent, custo_previsto)
      values (v_novo, mt_old.artigo_id, mt_old.numero, mt_old.tipo, mt_old.consumo, mt_old.loss_percent, mt_old.custo_previsto)
      returning id into v_novo_mt;
      insert into modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador, complementa_variante_ids)
      select v_novo_mt, mtv.variante_tecido_id, mtv.ordem, mtv.multiplicador, mtv.complementa_variante_ids
        from modelo_tecido_variantes mtv where mtv.modelo_tecido_id = mt_old.id;
    end loop;

    -- [E1 T2] a grade do card NOVO = a do original pela gravacao UNICA (so card interno; sem Programada: o card nasce sem Ordem enviada). 'pc_vale': o pc (total) manda;
    -- linha legada do original que nao fecha com os tamanhos sai COERENTE na copia (refeita pela proporcao do original). Linha sem peca nao e copiada.
    perform public._e1_grade_gravar(v_novo,
      (select coalesce(jsonb_agg(jsonb_build_object('variante_numero', g0.variante_numero, 'grade_total', g0.grade_total, 'grades', g0.grades)
                                 order by g0.variante_numero, g0.id), '[]'::jsonb)
         from modelo_grades g0 where g0.modelo_id = o.id),
      o.proporcoes, 'pc_vale');

    insert into modelo_aviamentos (modelo_id, aviamento_id, numero, consumo, loss_percent, custo_previsto, variante_aviamento_id)
    select v_novo, aviamento_id, numero, consumo, loss_percent, custo_previsto, variante_aviamento_id
      from modelo_aviamentos where modelo_id = o.id;

    insert into modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, cor_id, numero, consumo, loss_percent, custo_previsto)
    select _tenant, v_novo, etiqueta_id, cor_id, numero, consumo, loss_percent, custo_previsto
      from modelo_etiquetas where modelo_id = o.id;

    insert into modelo_observacoes (tenant_id, modelo_id, ordem, descricao, observacao)
    select _tenant, v_novo, ordem, descricao, observacao from modelo_observacoes where modelo_id = o.id;

    insert into modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor, aprovado, motivo_reprovacao, observacoes)
    select _tenant, v_novo, categoria_terceirizado_id, valor, null, null, observacoes
      from modelo_servico_mo where modelo_id = o.id;

    -- (3b) LINHA do bucket certo: casa (linha_id, categoria_id) do modelo → slot no bucket do OTB.
    select id into v_ln from plan_tecido_linhas
      where sub_id = v_sub_pt
        and linha_id is not distinct from o.linha_id
        and categoria_id is not distinct from o.categoria_principal_id
      order by ordem limit 1;
    if v_ln is null then
      insert into plan_tecido_linhas (sub_id, linha_id, categoria_id, ordem)
      values (v_sub_pt, o.linha_id, o.categoria_principal_id,
              coalesce((select max(ordem) + 1 from plan_tecido_linhas where sub_id = v_sub_pt), 0))
      returning id into v_ln;
    end if;

    select sl.id into v_slot
      from plan_tecido_slots sl
      where sl.linha_ref_id = v_ln and sl.modelo_id is null
      order by sl.slot_index
      limit 1 for update skip locked;

    if v_slot is not null then
      -- [tamanho-em v1] vaga livre reaproveitada: com card ela fica NULL (o valor mora no modelo, copiado da origem).
      update plan_tecido_slots set modelo_id = v_novo, tamanho_tipo = null where id = v_slot;
    else
      select coalesce(max(slot_index), -1) + 1 into v_slot_idx
        from plan_tecido_slots where linha_ref_id = v_ln;
      insert into plan_tecido_slots (linha_ref_id, modelo_id, slot_index, nome, preco_venda,
                                     categoria_id, custos_adicionais, custo_simulado)
      values (v_ln, v_novo, v_slot_idx, o.nome, o.preco_venda,
              o.categoria_principal_id, o.custos_adicionais, coalesce(o.custo_simulado, '{}'::jsonb))
      returning id into v_slot;
    end if;

    -- (3c) Copia materiais/variantes/proporcoes/categoria_tecido do slot ORIGEM (se houver) → destino.
    delete from plan_tecido_materiais where slot_id = v_slot;
    with src as (
      select ps.id as slot_id from plan_tecido_slots ps
        where ps.modelo_id = o.id and ps.tenant_id = _tenant limit 1
    ), mats as (
      insert into plan_tecido_materiais (slot_id, artigo_id, tipo, numero, consumo, loss_percent, ordem)
      select v_slot, pm.artigo_id, pm.tipo, pm.numero, pm.consumo, pm.loss_percent, pm.ordem
        from plan_tecido_materiais pm join src on pm.slot_id = src.slot_id
      returning id, tipo, numero
    )
    insert into plan_tecido_variantes (material_id, variante_tecido_id, ordem, multiplicador, grades, grade_total, cor_id, cor_apelido_id)
    select m.id, pv.variante_tecido_id, pv.ordem, pv.multiplicador, pv.grades, pv.grade_total, pv.cor_id, pv.cor_apelido_id
      from plan_tecido_variantes pv
      join plan_tecido_materiais pm_old on pm_old.id = pv.material_id
      join src on pm_old.slot_id = src.slot_id
      join mats m on m.tipo = pm_old.tipo and m.numero = pm_old.numero;
    update plan_tecido_slots dst set
      proporcoes = coalesce((select proporcoes from plan_tecido_slots where modelo_id = o.id and tenant_id = _tenant limit 1), dst.proporcoes),
      categoria_tecido_id = coalesce((select categoria_tecido_id from plan_tecido_slots where modelo_id = o.id and tenant_id = _tenant limit 1), dst.categoria_tecido_id)
    where dst.id = v_slot;

    v_out := v_out || jsonb_build_object('origem_modelo_id', o.id, 'novo_modelo_id', v_novo, 'slot_id', v_slot);
  end loop;

  return v_out;
end $function$;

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

CREATE OR REPLACE FUNCTION public._aplicar_plan_tecido_grade_core(_slot_id uuid, _variantes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_modelo uuid;
  v_slot_tenant uuid;
  v_enviado boolean;
  v_antes jsonb;
  v_depois jsonb;
  v_changed boolean := false;
begin
  select modelo_id, tenant_id into v_modelo, v_slot_tenant from plan_tecido_slots where id = _slot_id;
  if v_slot_tenant is null or v_slot_tenant is distinct from public.get_user_tenant_id() then
    raise exception 'Sem permissão sobre este item.' using errcode = '42501';
  end if;
  if v_modelo is null then
    raise exception 'Este item não está ligado a um modelo (card). Crie/associe o card antes de aplicar.' using errcode = 'P0001';
  end if;

  select enviado_cad into v_enviado from modelos where id = v_modelo;
  if coalesce(v_enviado, false) then
    raise exception 'Modelo já foi enviado ao CAD — ajuste a grade no CAD.' using errcode = '42501';
  end if;

  -- [E1 T2] a grade do card = a do plano pela gravacao UNICA (so a diferenca; total = soma; Programada preservada; variantes que o plano nao traz saem, como o purge de
  -- antes). Modo TAMANHOS, 'pc_vale': o pc (grade_total) manda e os tamanhos que nao fecham sao refeitos pela conta unica. `v_changed` = o conjunto da grade do card
  -- MUDOU de verdade (antes/depois), para o aviso de impacto so subir quando algo mudou.
  select coalesce(jsonb_object_agg(variante_numero::text, jsonb_build_object('g', grades, 't', grade_total)), '{}'::jsonb) into v_antes
    from modelo_grades where modelo_id = v_modelo;

  perform public._e1_grade_gravar(v_modelo,
    (select coalesce(jsonb_agg(jsonb_build_object(
               'variante_numero', coalesce((x.e->>'ordem')::int, 1),
               'grade_total', x.e->'grade_total',
               'grades', case when jsonb_typeof(x.e->'grades') = 'object' then x.e->'grades' else '{}'::jsonb end) order by x.n), '[]'::jsonb)
       from jsonb_array_elements(coalesce(_variantes, '[]'::jsonb)) with ordinality as x(e, n)),
    null, 'pc_vale');

  select coalesce(jsonb_object_agg(variante_numero::text, jsonb_build_object('g', grades, 't', grade_total)), '{}'::jsonb) into v_depois
    from modelo_grades where modelo_id = v_modelo;
  v_changed := v_antes is distinct from v_depois;

  if v_changed then
    perform public.marcar_revisao_por_mudanca(v_modelo, true, false, false);
  end if;

  return jsonb_build_object('modelo_id', v_modelo, 'changed', v_changed);
end $function$;

-- ======================================================================================================================================
-- 4) POS-CONDICOES: md5 DEPOIS das 10, ACL exata (ordem normalizada), atributos, privilegios de verdade, 1 assinatura de cada
-- ======================================================================================================================================
DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_plano_derivar(uuid)', '876cc3bbc12acc51424be2c70e4169ea', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'jsonb'),
      ('public._e1_card_ligar_forros(uuid)', '7d24eb5bea1409b26673ba49bc16655f', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'void'),
      ('public._e1_t1_compactar(uuid)', '9ec402b5a65a968562b5adb9524256da', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'jsonb'),
      ('public._e1_grade_gravar(uuid,jsonb,jsonb,text)', '21dd300904ed81742bc010efbcac2e79', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'jsonb')
    ) AS f(sig, md5esp, acl, ret)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.md5esp THEN
      RAISE EXCEPTION 'e1b2_pos: % nao ficou no DEPOIS esperado (%)', r.sig, r.md5esp USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
       WHERE p.oid = to_regprocedure(r.sig)
         AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = r.acl
         AND p.prosecdef AND p.provolatile = 'v' AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype::regtype::text = r.ret
    ) THEN
      RAISE EXCEPTION 'e1b2_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE')
       OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'e1b2_pos: privilegios de EXECUTE de % fora do esperado (so service_role)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)', 'd166aa65a0e997a852dc7e5c855a3b86', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]),
      ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', '8aed45445f9898c995809bc3820602d0', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]),
      ('public._salvar_grade_revenda_core(uuid,jsonb,integer)', '5b28bacde0a2b66db319627430892206', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]),
      ('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)', '8d000c08a05e8b90ba8c4f8bfcd423ab', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]),
      ('public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)', '368d278e7baa9601c468095f742cf357', ARRAY['authenticated=X/postgres', 'postgres=X/postgres', 'service_role=X/postgres']::text[]),
      ('public._aplicar_plan_tecido_grade_core(uuid,jsonb)', '466c4d463c20021d5ac97f0c238f6990', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[])
    ) AS f(sig, md5esp, acl)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.md5esp THEN
      RAISE EXCEPTION 'e1b2_pos: % nao ficou no DEPOIS esperado (%)', r.sig, r.md5esp USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
       WHERE p.oid = to_regprocedure(r.sig)
         AND coalesce((SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a), ARRAY[]::text[]) = r.acl
         AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']
    ) THEN
      RAISE EXCEPTION 'e1b2_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace
         AND p.proname IN ('_e1_plano_derivar', '_e1_card_ligar_forros', '_e1_t1_compactar', '_e1_grade_gravar')) <> 4 THEN
    RAISE EXCEPTION 'e1b2_pos: sobrecarga inesperada de alguma das 4 funcoes novas' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
