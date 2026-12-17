-- E1 - grade unica do card, T6 (BANCO, o ULTIMO do kit): a TRAVA, v2 do DELTA DA SOBRA (16/dez). (1) grade_total = soma dos tamanhos em modelo_grades - ou a SOBRA PELA PROPORCAO CONFIRMADA (gatilho BEFORE INSERT OR
-- UPDATE OF grades, grade_total, sobra_confirmada_em) e (2) o bloco do BOM (modelo_id, tipo, numero) unico em modelo_tecidos. Desenho: docs/superpowers/specs/2026-12-15-e1-grade-unica-design.md (5.1, 5.5, 6, 10, 13.2) -
-- plano: docs/superpowers/plans/2026-12-15-e1-grade-unica.md (T6) + docs/superpowers/plans/2026-12-16-e1-sobra-delta.md (D3).
-- GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b6.py; nunca editar a mao.
--
-- O QUE CRIA (nenhum dado muda; nenhuma funcao existente e redefinida):
--   1) FUNCAO public.fn_modelo_grade_fecha() RETURNS trigger (SECURITY DEFINER, search_path=public; REVOKE de PUBLIC, anon e authenticated; EXECUTE so service_role = o ACL de fn_modelo_grade_programada):
--      grade_total (NULL conta 0) = soma dos tamanhos de `grades` -> passa. Senao so passa a SOBRA PELA PROPORCAO CONFIRMADA: card INTERNO (modelos.origem, nulo = interno) E `sobra_confirmada_em` gravada E os tamanhos
--      gravados sao a conta nova do total com a proporcao do card e 0 < total - soma < S (`_e1_sobra_aceita(grades, total, modelos.proporcoes, _e1_tamanhos_loja(loja), modelos.tamanho_tipo)`: a MESMA forma do gravador unico).
--      Forma de sobra SEM a marca -> RAISE 'sobra_nao_confirmada: v% total % sobra %' (sobra = total - soma) USING ERRCODE = 'P0001'; qualquer outra coisa (PA/PI com marca, grade a mao, marca com a forma errada) ->
--      RAISE 'grade_nao_fecha: v% total % soma %' (a MESMA do gravador unico). A SOMA e a do _e1_grade_gravar, por valor (numero ou texto numerico, arredonda, negativo conta 0, o resto 0); nos dados da copia (7162 valores,
--      todos numeros inteiros >= 0) e a soma simples. `grades` que nao e objeto conta 0. A grade de uma linha legada so e conferida quando alguem a grava; modelos so e lido quando total <> soma.
--   2) GATILHO trg_aac_grade_fecha BEFORE INSERT OR UPDATE OF grades, grade_total, sobra_confirmada_em ON public.modelo_grades FOR EACH ROW (aac = DEPOIS do trg_aab_custo_fechado e do trg_aabz_grade_marcas (as marcas,
--      175000): card de custo fechado continua dando 42501 antes de qualquer P0001, e a marca que chega aqui ja foi limpa pelo aabz se grades/total mudaram sem ela ser regravada; a coluna da confirmacao entra na lista
--      para tirar a marca de uma linha com sobra tambem ser recusado; UPDATE so de grades_programada - Programada, fn_modelo_grade_programada, backfill - nao dispara).
--   3) INDICE modelo_tecidos_modelo_tipo_numero_uq UNIQUE (modelo_id, tipo, numero) (composta = segura para o embed do PostgREST; 0 duplicatas no Passo 0 e depois da correcao). Seguro apesar do "substituto"
--      de engine.ts:100: o substituto e VARIANTE de outro artigo dentro da MESMA linha de modelo_tecidos; a particao em 2+ materiais por artigo existe so no front (PlanTecidoSheet.modelosReais) e
--      slotDeModeloReal reagrupa por (tipo, numero) antes de gravar. modelo_id NULL nao conta (nulos nunca colidem).
--
-- A v1 desta migration (so total = soma, md5 3b648242) NUNCA saiu de uma transacao de teste: a guarda abaixo NAO a aceita como "ja existente" (so ausente | NEUTRA | DEPOIS v2); a NEUTRA e a MESMA de antes.
--
-- GUARDA DA IDA (a trava so liga com a grade coerente): aborta se (a) alguma linha de modelo_grades tem grade_total (NULL = 0) <> soma E NAO e uma sobra confirmada valida (card interno + marca + forma aceita) = `correcao_pendente: N linhas`;
--   (b) existe bloco repetido (modelo_id, tipo, numero) em modelo_tecidos = `bloco_duplicado: N grupos`. As 2 contagens rodam DEPOIS de travar as tabelas (LOCK TABLE ... ate o COMMIT), nao tem janela para um gravador
--   introduzir linha incoerente entre a conferencia e o gatilho. Se tudo ja esta no lugar (funcao no DEPOIS + gatilho + indice) nao trava nem conta (idempotente).
--   >>> BLUSA MARIENE (TPRG0827, Ave Rara, 187bada1-00bf-462b-8acd-11d745cf0e91; custo FECHADO, D5): na copia de 15/dez a linha v1 segue 74 x 1044 (a correcao T5 nao a toca: custo fechado). Se em producao o dono
--   >>> ainda nao a corrigiu a ida RECUSA com `correcao_pendente: 1 linhas` - e o comportamento pretendido (D5: "se nao, avisa e a trava so e ligada depois"). KIT, PASSO 0: conferir em PRODUCAO a grade da
--   >>> MARIENE (74 = 34|PPP 8, 36|PP 16, 38|P 25, 40|M 25, 42|G 0, 44|GG 0) e `correcao_pendente` zerado ANTES de marcar o horario da trava. Nos testes a MARIENE e corrigida dentro da txn (simula a correcao do dono).
-- DEPENDENCIAS (md5 COMPLETO na guarda): as da lista abaixo. A 175000 (as colunas de marca, `_e1_sobra_aceita`, o gatilho das marcas) e a 176000 (o gravador unico que grava a marca) TEM de estar no banco: sem elas a
--   guarda recusa com e1b6_dep (175000 + 176000 vao SEMPRE juntas; a trava e a ULTIMA). As 2 do kanban (+ a definicao do gatilho trg_kanban_regredir_cad_grades) sao o pino que a T5 deixou para esta guarda: o predicado
--   `kanban_pode_regredir` da lista da correcao as espelha; mudando uma delas a lista aprovada deixa de valer. KIT, PASSO 0: confirmar os mesmos md5/definicao em PRODUCAO.
--
-- TRAVAS DA IDA (por isso HORARIO CALMO; lock_timeout 1500ms: 55P03 = nada mudou, rodar de novo): LOCK TABLE public.modelo_tecidos IN SHARE MODE (CREATE UNIQUE INDEX; bloqueia ESCRITA em modelo_tecidos
--   por um instante, leitura segue) e LOCK TABLE public.modelo_grades IN SHARE ROW EXCLUSIVE MODE (CREATE TRIGGER; bloqueia escrita em modelo_grades). A ORDEM (BOM antes da grade) e a dos gravadores
--   (_salvar_modelo_bom_core grava modelo_tecidos e depois modelo_grades): travar na mesma ordem evita ciclo de espera com quem esta salvando. A guarda de dados so LE modelos/tenant_config (AccessShare).
--   Nada em auth/storage/realtime. Idempotente (2a vez = nenhuma DML).
--
-- DEPLOY: ANTES do SITE (o banco inteiro vai antes dele), depois da 175000 + 176000 (+ `_e1_autor_preencher_rodar`) e da CORRECAO (170000: lista aprovada, gerada DEPOIS do autor e rodada pelo kit) e em horario calmo; a ULTIMA do banco da E1 (depois dela a Entrada 250000 -> 260000 e, por ULTIMO, o SITE). Aplicar com psql -v ON_ERROR_STOP=1 -f <arquivo> (nunca \i dentro de BEGIN...ROLLBACK).
-- VOLTA (LIFO; o SITE volta PRIMEIRO): SITE -> Entrada 260000_down -> 250000_down -> 180000_down = o FREIO: SO `CREATE OR REPLACE FUNCTION` neutro (`RETURN NEW`; o gatilho e o indice FICAM) - nenhuma trava de tabela, instantaneo, qualquer hora (Ruling 46) ->
--   [_e1_correcao_desfazer, se o dono mandar: so com a trava neutralizada] -> 176000_down (ANTES do 20261103100000_down da Modularidade: Ruling 80) -> 175000_down -> 170000_down -> 160000_down -> 150000_down -> 140000_down -> 130000_down.
--   Os `_down_drop` sao opcionais, DEPOIS de todos os `_down`, em HORARIO CALMO (DROP INDEX toma AccessExclusive em modelo_tecidos, DROP TRIGGER em modelo_grades + ~23 tabelas de auth/storage/realtime via supautils, + DROP FUNCTION):
--   180000_down_drop ANTES do 175000_down_drop (Ruling 88). Nunca DROP TRIGGER/DROP INDEX no _down: eles prendem gravacao/leitura na hora. Depois do _down o indice UNIQUE segue vivo (bloco repetido continua recusado: 23505).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public.fn_modelo_grade_fecha()
--     ANTES  (ausente: funcao NOVA) | NEUTRA 722e9a3f129aec2d6ecdf2b2c45bc8b0 (so depois do _down)
--     DEPOIS 8397351af4e47187bfabe6f19ffd6554
--   gatilho trg_aac_grade_fecha: CREATE TRIGGER trg_aac_grade_fecha BEFORE INSERT OR UPDATE OF grades, grade_total, sobra_confirmada_em ON modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_modelo_grade_fecha()
--   indice  modelo_tecidos_modelo_tipo_numero_uq: CREATE UNIQUE INDEX modelo_tecidos_modelo_tipo_numero_uq ON modelo_tecidos USING btree (modelo_id, tipo, numero)
--   gatilho PINADO (nao e nosso): CREATE TRIGGER trg_kanban_regredir_cad_grades AFTER UPDATE OF grades_reais ON cad_grades FOR EACH ROW EXECUTE FUNCTION fn_kanban_regredir_cad_grades()
--   gatilho PINADO (as marcas, 175000): CREATE TRIGGER trg_aabz_grade_marcas BEFORE INSERT OR UPDATE OF grades, grade_total, grade_total_por, grade_total_em, sobra_confirmada_por, sobra_confirmada_em ON modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_e1_grade_marcas()
--   dependencias (md5 COMPLETO exigido pela guarda):
--     public._e1_correcao_rodar(jsonb,text,integer)   a65594b6e2eb61165c231b68a0ad8589   - a correcao unica (T5): tem de rodar ANTES da trava; a lista dela (com a 175000/176000: a sobra confirmada fica fora) e o que deixa a grade coerente (a guarda da ida confere o resultado)
--     public._kanban_regredir_modelo(uuid)   77298f6a39fbd9de8954db7b961d83c9   - o recuo do kanban manual: o predicado `kanban_pode_regredir` da lista da T5 o espelha (pino da T5, minor adiado)
--     public.fn_kanban_regredir_cad_grades()   a08c5fb9cd98573305fb86d4cc358508   - a funcao do gatilho trg_kanban_regredir_cad_grades (cad_grades, OF grades_reais): idem
--     public._e1_tamanhos_loja(uuid)   632c4eccc4624e3ab65946b70110f16e   - a grade de tamanhos da loja (130000): o gatilho a passa a `_e1_sobra_aceita`, a MESMA conta do gravador unico
--     public._e1_grade_gravar(uuid,jsonb,jsonb,text)   9c07d68e31e1fc3da93b35e2d02e8e14   - a gravacao unica da grade (a DEPOIS da 176000): dona dos textos `grade_nao_fecha: v% total % soma %` e `sobra_nao_confirmada: v% total % sobra %` que o gatilho repete, da conta (Soma por valor) que ele espelha e da marca que ele exige
--     public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)   c8f766f83413d91d398e3463182c3091   - a forma que a trava aceita (175000): tamanhos gravados = a conta nova E 0 < total - soma < S; o gatilho e a guarda da ida a chamam
--     public.fn_e1_grade_marcas()   607ce1eb114d0474ac9d48ec8fbe7f09   - o gatilho das marcas (175000, trg_aabz_*): roda ANTES desta trava e limpa a confirmacao quando grades/total mudam sem a marca ser regravada; sem ele uma marca velha seguiria "valida"
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA (estruturas): dependencias no md5 COMPLETO; a funcao nova ausente | NEUTRA (depois do _down) | DEPOIS; gatilho/indice proprios, se ja existem, na definicao esperada
-- ======================================================================================================================================
DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_correcao_rodar(jsonb,text,integer)', 'a65594b6e2eb61165c231b68a0ad8589'),
      ('public._kanban_regredir_modelo(uuid)', '77298f6a39fbd9de8954db7b961d83c9'),
      ('public.fn_kanban_regredir_cad_grades()', 'a08c5fb9cd98573305fb86d4cc358508'),
      ('public._e1_tamanhos_loja(uuid)', '632c4eccc4624e3ab65946b70110f16e'),
      ('public._e1_grade_gravar(uuid,jsonb,jsonb,text)', '9c07d68e31e1fc3da93b35e2d02e8e14'),
      ('public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)', 'c8f766f83413d91d398e3463182c3091'),
      ('public.fn_e1_grade_marcas()', '607ce1eb114d0474ac9d48ec8fbe7f09')
    ) AS f(sig, esperado)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.esperado THEN
      RAISE EXCEPTION 'e1b6_dep: % com texto inesperado (md5 %) - aplique a 20261231130000..176000 / outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') INTO v FROM pg_trigger t
   WHERE t.tgname = 'trg_kanban_regredir_cad_grades' AND t.tgrelid = to_regclass('public.cad_grades') AND NOT t.tgisinternal;
  IF v IS DISTINCT FROM 'CREATE TRIGGER trg_kanban_regredir_cad_grades AFTER UPDATE OF grades_reais ON cad_grades FOR EACH ROW EXECUTE FUNCTION fn_kanban_regredir_cad_grades()' THEN
    RAISE EXCEPTION 'e1b6_dep: gatilho trg_kanban_regredir_cad_grades com definicao inesperada (%) - outra frente mexeu; gere de novo', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') INTO v FROM pg_trigger t
   WHERE t.tgname = 'trg_aabz_grade_marcas' AND t.tgrelid = to_regclass('public.modelo_grades') AND NOT t.tgisinternal;
  IF v IS DISTINCT FROM 'CREATE TRIGGER trg_aabz_grade_marcas BEFORE INSERT OR UPDATE OF grades, grade_total, grade_total_por, grade_total_em, sobra_confirmada_por, sobra_confirmada_em ON modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_e1_grade_marcas()' THEN
    RAISE EXCEPTION 'e1b6_dep: gatilho trg_aabz_grade_marcas (as marcas, 175000) ausente ou com definicao inesperada (%) - aplique a 20261231175000 + 20261231176000; gere de novo', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.fn_modelo_grade_fecha()')));
  IF v IS NOT NULL AND v NOT IN ('8397351af4e47187bfabe6f19ffd6554', '722e9a3f129aec2d6ecdf2b2c45bc8b0') THEN
    RAISE EXCEPTION 'e1b6_dep: public.fn_modelo_grade_fecha() ja existe com outro texto (md5 %) - nao sobrescrevo', v USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') INTO v FROM pg_trigger t
   WHERE t.tgname = 'trg_aac_grade_fecha' AND t.tgrelid = to_regclass('public.modelo_grades') AND NOT t.tgisinternal;
  IF v IS NOT NULL AND v <> 'CREATE TRIGGER trg_aac_grade_fecha BEFORE INSERT OR UPDATE OF grades, grade_total, sobra_confirmada_em ON modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_modelo_grade_fecha()' THEN
    RAISE EXCEPTION 'e1b6_dep: gatilho trg_aac_grade_fecha ja existe com outra definicao (%) - nao sobrescrevo', v USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_indexdef(i.indexrelid), 'public.', '') INTO v FROM pg_index i WHERE i.indexrelid = to_regclass('public.modelo_tecidos_modelo_tipo_numero_uq');
  IF v IS NOT NULL AND v <> 'CREATE UNIQUE INDEX modelo_tecidos_modelo_tipo_numero_uq ON modelo_tecidos USING btree (modelo_id, tipo, numero)' THEN
    RAISE EXCEPTION 'e1b6_dep: indice modelo_tecidos_modelo_tipo_numero_uq ja existe com outra definicao (%) - nao sobrescrevo', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) GUARDA (dados), SOB TRAVA: so se ainda falta algo (funcao fora do DEPOIS, gatilho ou indice ausente)
-- ======================================================================================================================================
DO $dados$
DECLARE
  v_n bigint;
  v_pronto boolean;
BEGIN
  v_pronto := md5(pg_get_functiondef(to_regprocedure('public.fn_modelo_grade_fecha()'))) = '8397351af4e47187bfabe6f19ffd6554'
              AND EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_aac_grade_fecha' AND t.tgrelid = to_regclass('public.modelo_grades') AND NOT t.tgisinternal)
              AND to_regclass('public.modelo_tecidos_modelo_tipo_numero_uq') IS NOT NULL;
  IF v_pronto THEN
    RETURN;
  END IF;
  LOCK TABLE public.modelo_tecidos IN SHARE MODE;
  LOCK TABLE public.modelo_grades IN SHARE ROW EXCLUSIVE MODE;
  -- linha incoerente = total <> soma E nao e uma sobra confirmada valida (a MESMA regra do gatilho: card interno + sobra_confirmada_em + forma que `_e1_sobra_aceita` reconhece com a proporcao do card)
  SELECT count(*) INTO v_n FROM public.modelo_grades g
   WHERE coalesce(g.grade_total, 0) <> CASE WHEN jsonb_typeof(g.grades) = 'object' THEN coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(g.grades) AS ce), 0) ELSE 0 END
     AND NOT (g.sobra_confirmada_em IS NOT NULL AND EXISTS (
           SELECT 1 FROM public.modelos m
            WHERE m.id = g.modelo_id AND coalesce(m.origem, 'interno') = 'interno'
              AND public._e1_sobra_aceita(g.grades, coalesce(g.grade_total, 0), coalesce(m.proporcoes, '{}'::jsonb), public._e1_tamanhos_loja(m.tenant_id), m.tamanho_tipo)));
  IF v_n > 0 THEN
    RAISE EXCEPTION 'correcao_pendente: % linhas', v_n USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_n FROM (SELECT 1 FROM public.modelo_tecidos GROUP BY modelo_id, tipo, numero HAVING count(*) > 1 AND modelo_id IS NOT NULL) d;
  IF v_n > 0 THEN
    RAISE EXCEPTION 'bloco_duplicado: % grupos', v_n USING ERRCODE = 'P0001';
  END IF;
END
$dados$;

-- ======================================================================================================================================
-- 2) A FUNCAO (a ativa, se estava neutra) + ACL; 3) O GATILHO e o INDICE (so se faltam)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.fn_modelo_grade_fecha()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_soma numeric;
  v_tenant uuid;
  v_origem text;
  v_prop jsonb;
  v_tipo text;
BEGIN
  -- E1 (T6, v2 do delta da sobra, 16/dez, 13.2): a TRAVA. grade_total (NULL conta 0) tem de ser igual a soma dos tamanhos de `grades` (a conta do _e1_grade_gravar: por valor, arredonda, negativo = 0);
  -- UNICA excecao: a SOBRA PELA PROPORCAO CONFIRMADA = card INTERNO + sobra_confirmada_em gravada + os tamanhos sao a conta nova do total com a proporcao do card e 0 < total - soma < S (a forma que
  -- _e1_sobra_aceita reconhece, a MESMA do gravador unico). Forma de sobra SEM a marca = `sobra_nao_confirmada`; qualquer outra coisa = `grade_nao_fecha` (PA/PI e grade a mao continuam recusados).
  -- Ultima garantia: o gravador unico (_e1_grade_gravar) ja recusa/refaz antes; isto pega o INSERT/UPDATE direto e qualquer gravador esquecido. O gatilho das marcas (trg_aabz_*) roda ANTES e limpa a marca
  -- quando grades/total mudam sem a marca ser regravada: aqui a marca que chega e a que vale. UPDATE so de grades_programada nao dispara (o gatilho e OF grades, grade_total, sobra_confirmada_em).
  -- Os textos das mensagens sao os do gravador; a frase em PT mora em mensagemBackend (src/lib/erro-mensagem.ts). A leitura de modelos so acontece quando total <> soma (o caminho normal nao toca nele).
  v_soma := CASE WHEN jsonb_typeof(NEW.grades) = 'object' THEN coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(NEW.grades) AS ce), 0) ELSE 0 END;
  IF coalesce(NEW.grade_total, 0) = v_soma THEN
    RETURN NEW;
  END IF;
  SELECT m.tenant_id, m.origem, m.proporcoes, m.tamanho_tipo INTO v_tenant, v_origem, v_prop, v_tipo FROM public.modelos m WHERE m.id = NEW.modelo_id;
  IF FOUND AND coalesce(v_origem, 'interno') = 'interno'
     AND public._e1_sobra_aceita(NEW.grades, coalesce(NEW.grade_total, 0), coalesce(v_prop, '{}'::jsonb), public._e1_tamanhos_loja(v_tenant), v_tipo) THEN
    IF NEW.sobra_confirmada_em IS NOT NULL THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'sobra_nao_confirmada: v% total % sobra %', NEW.variante_numero, coalesce(NEW.grade_total, 0), coalesce(NEW.grade_total, 0) - v_soma USING ERRCODE = 'P0001';
  END IF;
  RAISE EXCEPTION 'grade_nao_fecha: v% total % soma %', NEW.variante_numero, coalesce(NEW.grade_total, 0), v_soma USING ERRCODE = 'P0001';
END
$function$;

REVOKE ALL ON FUNCTION public.fn_modelo_grade_fecha() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_modelo_grade_fecha() TO service_role;

DO $obj$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_aac_grade_fecha' AND t.tgrelid = to_regclass('public.modelo_grades') AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_aac_grade_fecha BEFORE INSERT OR UPDATE OF grades, grade_total, sobra_confirmada_em ON public.modelo_grades FOR EACH ROW EXECUTE FUNCTION public.fn_modelo_grade_fecha();
  END IF;
  IF to_regclass('public.modelo_tecidos_modelo_tipo_numero_uq') IS NULL THEN
    CREATE UNIQUE INDEX modelo_tecidos_modelo_tipo_numero_uq ON public.modelo_tecidos (modelo_id, tipo, numero);
  END IF;
END
$obj$;

-- ======================================================================================================================================
-- 4) POS-CONDICOES: md5 DEPOIS, ACL exata, atributos, so service_role executa, gatilho ligado na definicao esperada, indice unico valido, 1 so assinatura
-- ======================================================================================================================================
DO $pos$
DECLARE
  v text;
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.fn_modelo_grade_fecha()'))) IS DISTINCT FROM '8397351af4e47187bfabe6f19ffd6554' THEN
    RAISE EXCEPTION 'e1b6_pos: public.fn_modelo_grade_fecha() nao ficou no DEPOIS esperado (8397351af4e47187bfabe6f19ffd6554)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.oid = to_regprocedure('public.fn_modelo_grade_fecha()')
       AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]
       AND p.prosecdef AND p.provolatile = 'v' AND p.proconfig = ARRAY['search_path=public']::text[] AND p.prorettype = 'trigger'::regtype
  ) THEN
    RAISE EXCEPTION 'e1b6_pos: ACL/atributos de public.fn_modelo_grade_fecha() mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', to_regprocedure('public.fn_modelo_grade_fecha()'), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure('public.fn_modelo_grade_fecha()'), 'EXECUTE')
     OR NOT has_function_privilege('service_role', to_regprocedure('public.fn_modelo_grade_fecha()'), 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure('public.fn_modelo_grade_fecha()') AND x.grantee = 0) THEN
    RAISE EXCEPTION 'e1b6_pos: privilegios de EXECUTE de public.fn_modelo_grade_fecha() fora do esperado (so service_role; nunca PUBLIC/anon/authenticated)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_modelo_grade_fecha') <> 1 THEN
    RAISE EXCEPTION 'e1b6_pos: sobrecarga inesperada de fn_modelo_grade_fecha' USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') || '|' || t.tgenabled::text INTO v FROM pg_trigger t
   WHERE t.tgname = 'trg_aac_grade_fecha' AND t.tgrelid = to_regclass('public.modelo_grades') AND NOT t.tgisinternal;
  IF v IS DISTINCT FROM 'CREATE TRIGGER trg_aac_grade_fecha BEFORE INSERT OR UPDATE OF grades, grade_total, sobra_confirmada_em ON modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_modelo_grade_fecha()|O' THEN
    RAISE EXCEPTION 'e1b6_pos: gatilho trg_aac_grade_fecha ausente, desligado ou com outra definicao (%)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_indexdef(i.indexrelid), 'public.', '') || '|' || i.indisunique::text || '|' || i.indisvalid::text INTO v FROM pg_index i WHERE i.indexrelid = to_regclass('public.modelo_tecidos_modelo_tipo_numero_uq');
  IF v IS DISTINCT FROM 'CREATE UNIQUE INDEX modelo_tecidos_modelo_tipo_numero_uq ON modelo_tecidos USING btree (modelo_id, tipo, numero)|true|true' THEN
    RAISE EXCEPTION 'e1b6_pos: indice modelo_tecidos_modelo_tipo_numero_uq ausente, invalido ou com outra definicao (%)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
