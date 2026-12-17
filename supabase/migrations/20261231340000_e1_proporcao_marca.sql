-- E1 / re-revisao do Deploy A (I-1, 17/dez): a GUARDA DA PROPORCAO NO SERVIDOR. A confirmacao da sobra vale SO para aquele (total, proporcao) (spec E1 13.2: "mudou um dos dois, o servidor apaga a marca";
-- "nunca fica gravada sobra sem confirmacao"). A trava (20261231180000, trg_aac_grade_fecha) so dispara em UPDATE OF grades, grade_total, sobra_confirmada_em de modelo_grades: mudar modelos.proporcoes SOZINHO
-- (PostgREST, aba velha aberta no dia do deploy, salvar_card_planejamento so com o cabecalho, _salvar_cad_completo_core com _grades vazio) deixava a cor com uma marca que so valia para a proporcao de ANTES
-- (Debugger C-009/C-015: 74 confirmado em 1-2-3-3 + proporcao 1-1-1-1 = linha 74 x soma 72 com marca; o proximo Salvar com BOM era recusado e a linha entrava em correcao_pendente). A tela ja foi consertada
-- (a proporcao mudada leva o BOM junto); esta migration e a metade do SERVIDOR: vale para quem nao passa pela tela.
-- O QUE CRIA (nenhum dado muda; nenhuma funcao existente e redefinida):
--   1) FUNCAO public.fn_e1_proporcao_marca() RETURNS trigger (SECURITY DEFINER, search_path=public - como fn_modelo_grade_fecha: le modelo_grades e tenant_config sem depender do papel de quem salva; REVOKE de PUBLIC,
--      anon e authenticated; EXECUTE so service_role = o mesmo ACL de fn_modelo_grade_fecha). RELE a linha viva de modelos (o NEW de um evento adiado pode estar velho). Card apagado ou nao interno (PA/PI/revenda/
--      importado: nao ha sobra pela proporcao) = nada a conferir. Para cada cor do card COM a marca (sobra_confirmada_em) e total (NULL conta 0) <> soma dos tamanhos (a MESMA soma por valor da trava e do gravador
--      unico): se `_e1_sobra_aceita(grades, total, proporcao de agora, _e1_tamanhos_loja(loja), tamanho_tipo)` for falso, a marca deixou de valer = RAISE 'grade_nao_fecha: v% total % soma %' USING ERRCODE = 'P0001'
--      (ASCII; o texto que a trava e o gravador unico ja usam e que a tela NOVA ja traduz com a cor e os dois numeros: mensagemBackend, src/lib/erro-mensagem.ts; a aba VELHA mostra o texto cru ate recarregar, como na trava 180000). RECUSA a transacao; NAO apaga a marca (apagar
--      deixaria "sobra sem confirmacao", que a trava recusa). Passa: proporcao equivalente (2-4-6-6 de 1-2-3-3: os pesos reduzidos sao os mesmos), cor SEM marca, marca com total = soma, card nao interno.
--      tamanho_tipo NAO entra no gatilho: `_e1_sobra_aceita` chama `_e1_pesos_reduzidos`/`_e1_destrinchar`, que so usam o tipo no ramo sem proporcao inteira (o maior resto), onde `_e1_sobra_aceita` ja devolveu falso.
--   2) CONSTRAINT TRIGGER trg_e1_proporcao_marca AFTER UPDATE OF proporcoes ON public.modelos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.proporcoes IS DISTINCT FROM NEW.proporcoes). ADIADO (roda no COMMIT)
--      DE PROPOSITO: o Salvar do Sheet grava o cabecalho (modelos.proporcoes) ANTES do BOM (salvar_card_planejamento) e o gravador unico (_e1_grade_gravar) grava a proporcao ANTES das linhas; um gatilho imediato
--      veria as linhas e a marca VELHAS e recusaria um Salvar correto (o automatico LIGADO que refaz os tamanhos e a confirmacao). No COMMIT o estado final da transacao ja esta gravado. Mesmo padrao do kanban/
--      20261027100000 (constraint trigger adiado). INSERT nao dispara (Replicar/Criar card nascem sem marca antiga a proteger; a marca copiada do replicar vem com a mesma proporcao da origem).
-- QUEM MAIS GRAVA modelos.proporcoes (impacto cruzado; nenhum Salvar legitimo e recusado, todos deixam marca valida ou sem marca no COMMIT): _e1_grade_gravar (proporcao antes das linhas), salvar_card_planejamento
--   (cabecalho antes do BOM), _salvar_cad_completo_core (a proporcao do CAD; NULL vira {} como sempre - com marca de sobra isso passa a ser recusado: sem proporcao a marca nao vale), UPDATE direto pela API.
-- GUARDA DA IDA (idempotente: aplicar de novo e no-op): (a) as 3 dependencias no md5 COMPLETO (`_e1_sobra_aceita` c8f766f8 = 175000, `_e1_tamanhos_loja` 632c4ecc = 130000, `fn_modelo_grade_fecha` 8397351a = a TRAVA
--   da 180000) e o gatilho da trava (trg_aac_grade_fecha) LIGADO na definicao da 180000 - a guarda exige a trava VIVA (sem ela a marca nem e conferida na gravacao); outro texto = P0001 `e1prop_dep`, nada muda;
--   (b) a funcao propria ausente | NEUTRA (so depois do _down) | DEPOIS e o gatilho proprio, se existe, na definicao esperada = senao P0001 `e1prop_fn`/`e1prop_trg`; (c) DADOS, DEPOIS de travar modelos (LOCK TABLE ate o
--   COMMIT: nao ha janela para um Salvar mudar a proporcao entre a conta e o gatilho), so se ainda falta algo: a contagem de cores com marca, total <> soma e a forma NAO aceita com a proporcao de HOJE = P0001
--   `proporcao_marca_pendente: N linhas` (esperado 0: a guarda da 180000 ja exigiu a grade coerente; N > 0 = a proporcao mudou depois da confirmacao - corrigir as linhas antes, a ida nao decide por voce).
-- TRAVAS DA IDA (por isso HORARIO CALMO; lock_timeout 1500ms: 55P03 = nada mudou, rodar de novo): CREATE CONSTRAINT TRIGGER toma ShareRowExclusiveLock em public.modelos (a tabela mais quente) ate o COMMIT: bloqueia
--   ESCRITA em modelos por uns milissegundos, a leitura segue. LOCK TABLE public.modelos IN SHARE ROW EXCLUSIVE MODE explicito antes da contagem (a mesma trava, na ordem certa). CREATE TRIGGER NAO pega as tabelas
--   de auth/storage/realtime (so o DROP TRIGGER pega, via supautils: ver o _down_drop). A funcao (CREATE OR REPLACE) so mexe no catalogo. Nada mais.
-- DEPLOY: banco ANTES do SITE, no kit conjunto do Deploy A, DEPOIS da 330000 e em horario calmo (... 300000 -> 310000 -> 320000 -> 330000 -> 340000 -> SITE); exige a trava (180000) viva. Site velho + banco novo: a
--   proporcao mudada por aba velha numa cor com marca que deixa de valer e RECUSADA no Salvar (era o defeito) - a aba velha mostra a mensagem crua `grade_nao_fecha: ...` ate recarregar a pagina (igual a trava 180000). Site novo + banco velho: so a tela protege (a API direta segue sem guarda).
-- VOLTA (LIFO; o SITE volta PRIMEIRO): SITE -> 20261231340000_e1_proporcao_marca_down (o FREIO: SO `CREATE OR REPLACE FUNCTION` neutro - `RETURN NULL`; o gatilho FICA; nenhuma trava de tabela, qualquer hora) ANTES
--   do 20261231330000_e1_replicar_vaga_com_dados_down e do 180000_down. O 20261231340000_e1_proporcao_marca_down_drop (DROP TRIGGER + DROP FUNCTION) e opcional, DEPOIS de todos os _down e em HORARIO CALMO.
--   COM A 340000 VIVA RECUSAM (guarda deles; desfazer a 340000 antes): 20261231175000_e1_sobra_regra_down (e1b7_down: "ainda usam as funcoes da 175000" - a funcao cita `_e1_sobra_aceita`).
--   O 20261231180000_e1_trava_down NAO recusa com a 340000 viva (a guarda dele so olha os proprios objetos), mas a LIFO manda desfazer a 340000 ANTES: a ida da 340000 exige a trava VIVA, e com a trava neutra a marca nao e mais conferida na gravacao.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza). Gerada por script fora do git; o md5 da funcao foi PROVADO aplicando numa txn revertida.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public.fn_e1_proporcao_marca()
--     ANTES  (ausente: funcao NOVA) | NEUTRA 33c9ade76cf2189634f394f55a4ccff1 (so depois do _down)
--     DEPOIS a7cce61d564136d48b088889004cd8f9
--   gatilho trg_e1_proporcao_marca: CREATE CONSTRAINT TRIGGER trg_e1_proporcao_marca AFTER UPDATE OF proporcoes ON modelos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((old.proporcoes IS DISTINCT FROM new.proporcoes)) EXECUTE FUNCTION fn_e1_proporcao_marca()
--   gatilho PINADO (a trava, 180000): CREATE TRIGGER trg_aac_grade_fecha BEFORE INSERT OR UPDATE OF grades, grade_total, sobra_confirmada_em ON modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_modelo_grade_fecha()
--   dependencias (md5 COMPLETO exigido pela guarda):
--     public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)   c8f766f83413d91d398e3463182c3091   - a forma que a trava aceita (175000): a MESMA conta que este gatilho usa para dizer se a marca ainda vale
--     public._e1_tamanhos_loja(uuid)   632c4eccc4624e3ab65946b70110f16e   - a grade de tamanhos da loja (130000)
--     public.fn_modelo_grade_fecha()   8397351af4e47187bfabe6f19ffd6554   - a TRAVA (180000, DEPOIS): a guarda exige a trava viva; a soma por valor e o texto da recusa sao os dela
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA (estruturas): dependencias no md5 COMPLETO + a trava viva; a funcao propria ausente | NEUTRA | DEPOIS; o gatilho proprio, se ja existe, na definicao esperada
-- ======================================================================================================================================
DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)', 'c8f766f83413d91d398e3463182c3091'),
      ('public._e1_tamanhos_loja(uuid)', '632c4eccc4624e3ab65946b70110f16e'),
      ('public.fn_modelo_grade_fecha()', '8397351af4e47187bfabe6f19ffd6554')
    ) AS f(sig, esperado)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.esperado THEN
      RAISE EXCEPTION 'e1prop_dep: % com texto inesperado (md5 %) - aplique a 20261231130000..180000 (a trava tem de estar VIVA) / outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') || '|' || t.tgenabled::text INTO v FROM pg_trigger t
   WHERE t.tgname = 'trg_aac_grade_fecha' AND t.tgrelid = to_regclass('public.modelo_grades') AND NOT t.tgisinternal;
  IF v IS DISTINCT FROM 'CREATE TRIGGER trg_aac_grade_fecha BEFORE INSERT OR UPDATE OF grades, grade_total, sobra_confirmada_em ON modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_modelo_grade_fecha()|O' THEN
    RAISE EXCEPTION 'e1prop_dep: gatilho trg_aac_grade_fecha (a trava, 180000) ausente, desligado ou com definicao inesperada (%) - aplique a 20261231180000; gere de novo', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.modelo_grades') AND a.attname = 'sobra_confirmada_em' AND NOT a.attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.modelos') AND a.attname = 'proporcoes' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION 'e1prop_dep: modelo_grades.sobra_confirmada_em / modelos.proporcoes ausente - aplique a 20261231175000' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.fn_e1_proporcao_marca()')));
  IF v IS NOT NULL AND v NOT IN ('a7cce61d564136d48b088889004cd8f9', '33c9ade76cf2189634f394f55a4ccff1') THEN
    RAISE EXCEPTION 'e1prop_fn: public.fn_e1_proporcao_marca() ja existe com outro texto (md5 %) - nao sobrescrevo', v USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') INTO v FROM pg_trigger t
   WHERE t.tgname = 'trg_e1_proporcao_marca' AND t.tgrelid = to_regclass('public.modelos') AND NOT t.tgisinternal;
  IF v IS NOT NULL AND v <> 'CREATE CONSTRAINT TRIGGER trg_e1_proporcao_marca AFTER UPDATE OF proporcoes ON modelos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((old.proporcoes IS DISTINCT FROM new.proporcoes)) EXECUTE FUNCTION fn_e1_proporcao_marca()' THEN
    RAISE EXCEPTION 'e1prop_trg: gatilho trg_e1_proporcao_marca ja existe com outra definicao (%) - nao sobrescrevo', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) GUARDA (dados), SOB TRAVA: so se ainda falta algo (funcao fora do DEPOIS ou gatilho ausente)
-- ======================================================================================================================================
DO $dados$
DECLARE
  v_n bigint;
  v_pronto boolean;
BEGIN
  v_pronto := coalesce(md5(pg_get_functiondef(to_regprocedure('public.fn_e1_proporcao_marca()'))) = 'a7cce61d564136d48b088889004cd8f9', false)
              AND EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_e1_proporcao_marca' AND t.tgrelid = to_regclass('public.modelos') AND NOT t.tgisinternal);
  IF v_pronto THEN
    RETURN;
  END IF;
  LOCK TABLE public.modelos IN SHARE ROW EXCLUSIVE MODE;
  -- cor com marca, total <> soma e a forma NAO aceita com a proporcao de hoje (a MESMA regra do gatilho: card interno)
  SELECT count(*) INTO v_n FROM public.modelo_grades g
    JOIN public.modelos m ON m.id = g.modelo_id
   WHERE g.sobra_confirmada_em IS NOT NULL AND coalesce(m.origem, 'interno') = 'interno'
     AND coalesce(g.grade_total, 0) <> CASE WHEN jsonb_typeof(g.grades) = 'object' THEN coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(g.grades) AS ce), 0) ELSE 0 END
     AND NOT public._e1_sobra_aceita(g.grades, coalesce(g.grade_total, 0), coalesce(m.proporcoes, '{}'::jsonb), public._e1_tamanhos_loja(m.tenant_id), m.tamanho_tipo);
  IF v_n > 0 THEN
    RAISE EXCEPTION 'proporcao_marca_pendente: % linhas', v_n USING ERRCODE = 'P0001';
  END IF;
END
$dados$;

-- ======================================================================================================================================
-- 2) A FUNCAO (a ativa, se estava neutra) + ACL; 3) O GATILHO (so se falta)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.fn_e1_proporcao_marca()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_prop jsonb;
  v_tipo text;
  r record;
BEGIN
  -- E1 (Deploy A, re-revisao I-1, 17/dez, spec 13.2): a confirmacao da sobra vale SO para aquele (total, proporcao). Este gatilho e ADIADO (roda no COMMIT, quando o estado final da transacao ja esta gravado):
  -- o Salvar do Sheet grava o cabecalho (modelos.proporcoes) ANTES do BOM e o gravador unico grava a proporcao ANTES das linhas, entao um gatilho imediato veria as linhas velhas e recusaria um Salvar correto.
  -- RELE a linha viva (o NEW de um evento adiado pode estar velho). Card apagado ou nao interno (PA/PI/revenda/importado: nao ha sobra pela proporcao) = nada a conferir.
  -- Recusa SO quando uma cor do card tem a marca de sobra confirmada (sobra_confirmada_em), total <> soma dos tamanhos E `_e1_sobra_aceita` ja nao aceita a forma com a proporcao de agora = a marca deixou de
  -- valer. NAO apaga a marca (apagar deixaria sobra sem confirmacao, o que a trava trg_aac_grade_fecha recusa): recusa a transacao inteira, com o texto que a trava e o gravador unico ja usam
  -- (a frase em PT, com a cor e os dois numeros, mora em mensagemBackend, src/lib/erro-mensagem.ts). Marca com total = soma nunca recusa (nao ha sobra). tamanho_tipo nao entra: `_e1_sobra_aceita` nao depende dele.
  SELECT m.tenant_id, m.origem, m.proporcoes, m.tamanho_tipo INTO v_tenant, v_origem, v_prop, v_tipo FROM public.modelos m WHERE m.id = NEW.id;
  IF NOT FOUND OR coalesce(v_origem, 'interno') <> 'interno' THEN
    RETURN NULL;
  END IF;
  FOR r IN
    SELECT g.variante_numero, g.grades, coalesce(g.grade_total, 0) AS total,
           CASE WHEN jsonb_typeof(g.grades) = 'object' THEN coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(g.grades) AS ce), 0) ELSE 0 END AS soma
      FROM public.modelo_grades g
     WHERE g.modelo_id = NEW.id AND g.sobra_confirmada_em IS NOT NULL
     ORDER BY g.variante_numero
  LOOP
    IF r.total <> r.soma AND NOT public._e1_sobra_aceita(r.grades, r.total, coalesce(v_prop, '{}'::jsonb), public._e1_tamanhos_loja(v_tenant), v_tipo) THEN
      RAISE EXCEPTION 'grade_nao_fecha: v% total % soma %', r.variante_numero, r.total, r.soma USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NULL;
END
$function$;

REVOKE ALL ON FUNCTION public.fn_e1_proporcao_marca() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_e1_proporcao_marca() TO service_role;

DO $obj$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_e1_proporcao_marca' AND t.tgrelid = to_regclass('public.modelos') AND NOT t.tgisinternal) THEN
    CREATE CONSTRAINT TRIGGER trg_e1_proporcao_marca AFTER UPDATE OF proporcoes ON public.modelos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.proporcoes IS DISTINCT FROM NEW.proporcoes) EXECUTE FUNCTION public.fn_e1_proporcao_marca();
  END IF;
END
$obj$;

-- ======================================================================================================================================
-- 4) POS-CONDICOES: md5 DEPOIS, ACL exata, atributos, so service_role executa, 1 so assinatura, gatilho ligado na definicao esperada (adiado)
-- ======================================================================================================================================
DO $pos$
DECLARE
  v text;
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.fn_e1_proporcao_marca()'))) IS DISTINCT FROM 'a7cce61d564136d48b088889004cd8f9' THEN
    RAISE EXCEPTION 'e1prop_pos: public.fn_e1_proporcao_marca() nao ficou no DEPOIS esperado (a7cce61d564136d48b088889004cd8f9)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.oid = to_regprocedure('public.fn_e1_proporcao_marca()')
       AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]
       AND p.prosecdef AND p.provolatile = 'v' AND p.proconfig = ARRAY['search_path=public']::text[] AND p.prorettype = 'trigger'::regtype
  ) THEN
    RAISE EXCEPTION 'e1prop_pos: ACL/atributos de public.fn_e1_proporcao_marca() mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', to_regprocedure('public.fn_e1_proporcao_marca()'), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure('public.fn_e1_proporcao_marca()'), 'EXECUTE')
     OR NOT has_function_privilege('service_role', to_regprocedure('public.fn_e1_proporcao_marca()'), 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure('public.fn_e1_proporcao_marca()') AND x.grantee = 0) THEN
    RAISE EXCEPTION 'e1prop_pos: privilegios de EXECUTE de public.fn_e1_proporcao_marca() fora do esperado (so service_role; nunca PUBLIC/anon/authenticated)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_e1_proporcao_marca') <> 1 THEN
    RAISE EXCEPTION 'e1prop_pos: sobrecarga inesperada de fn_e1_proporcao_marca' USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') || '|' || t.tgenabled::text INTO v FROM pg_trigger t
   WHERE t.tgname = 'trg_e1_proporcao_marca' AND t.tgrelid = to_regclass('public.modelos') AND NOT t.tgisinternal;
  IF v IS DISTINCT FROM 'CREATE CONSTRAINT TRIGGER trg_e1_proporcao_marca AFTER UPDATE OF proporcoes ON modelos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((old.proporcoes IS DISTINCT FROM new.proporcoes)) EXECUTE FUNCTION fn_e1_proporcao_marca()|O' THEN
    RAISE EXCEPTION 'e1prop_pos: gatilho trg_e1_proporcao_marca ausente, desligado ou com outra definicao (%)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
