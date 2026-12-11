-- NCM so com 8 numeros (T1, parte 1/3) - GATILHO trg_ncm_digitos em modelos, artigos e aviamentos.
-- Spec docs/superpowers/specs/2026-12-11-ncm-digitos-cq-expedicao-design.md. Plano docs/superpowers/plans/2026-12-11-ncm-digitos-cq-expedicao.md (Task 1).
-- Inversos: supabase/rollback/20261229100000_ncm_oito_digitos_down.sql (NEUTRO: a funcao vira passa-direto; gatilhos ficam) e
-- 20261229100000_ncm_oito_digitos_down_drop.sql (SEPARADO e opcional: DROP TRIGGER x3 + DROP FUNCTION; exige a funcao NEUTRA).
--
-- REGRA (vale para toda escrita que chegue ao banco - tela velha, importacao, Visao Geral, Integracao, API):
--   * so numeros; preenchido = EXATAMENTE 8 (^[0-9]{8}$); vazio/so espaco = NULL;
--   * tira tudo que nao e numero ("6104.43.00" vira "61044300") e RECUSA o que nao fecha 8:
--       RAISE EXCEPTION 'ncm_invalido: precisa ter 8 numeros' USING ERRCODE = 'P0001'   (ASCII; a tela traduz pelo prefixo)
--     texto nao vazio sem numero nenhum ("abc") tambem e RECUSADO: nunca apaga o NCM existente em silencio;
--   * valida SO quando o NCM MUDA: UPDATE sem mudanca no NCM (ou com o mesmo valor no SET) nunca reescreve nem valida - o valor antigo
--     invalido ("111111") nao bloqueia o resto do registro, e o produto Integravel/Integrado com NCM travado e valor antigo com ponto
--     continua salvando outro campo (se o gatilho reescrevesse o NCM, a trava integracao_travado: ncm dispararia). INSERT nao tem "antigo":
--     sempre valida (consequencia: copiar um card com NCM curto legado - Duplicar/Replicar - falha com ncm_invalido ate o NCM ser corrigido).
--   * porta de SISTEMA: com `app.ncm_sistema = 'on'` (GUC por transacao) a funcao deixa passar. So os _down da limpeza (20261229110000) a
--     ligam (e RESTAURAM o valor de antes), para devolver o valor antigo com ponto sem o proprio gatilho normalizar de volta. Nenhum caminho
--     do cliente liga essa GUC. Sem ela o inverso da limpeza seria um no-op silencioso quando rodado antes do _down desta migration (LIFO).
--
-- O QUE MUDA: 1 funcao nova (public.fn_ncm_oito_digitos, trigger, SECURITY INVOKER, search_path=public, REVOKE EXECUTE de PUBLIC/anon/
-- authenticated - inv. 9; o gatilho segue disparando para authenticated, o EXECUTE so e conferido no CREATE TRIGGER) + 3 gatilhos
-- trg_ncm_digitos (BEFORE INSERT OR UPDATE OF ncm, FOR EACH ROW) + COMMENT ON COLUMN das 3 colunas ncm. Nenhum dado muda (a limpeza do que
-- ja esta gravado e a 20261229110000). O nome "trg_ncm_digitos" ordena ANTES de trg_zz_integracao_trava (modelos): o gatilho normaliza e
-- depois a trava da Integracao compara - sem bypass da trava.
--
-- TRAVA (medida por diferenca de pg_locks, receita R6): CREATE TRIGGER pega SO ShareRowExclusive em modelos, artigos e aviamentos ate o
-- COMMIT (bloqueia escrita nelas por alguns ms; leitura passa); nada em auth/storage/realtime. lock_timeout 1500ms: 55P03 = NADA mudou
-- (txn unica), rode o arquivo de novo (horario calmo). A ida NAO faz DROP TRIGGER, nem IF EXISTS: o DROP TRIGGER (mesmo de gatilho
-- inexistente) pega AccessExclusive em ~23 tabelas de auth/storage/realtime via supautils (medido) e trava o LOGIN. Idempotencia = guarda
-- DEFINITION-AWARE em pg_trigger: existe IDENTICO (ativo, esta funcao, tgtype 23, so a coluna ncm) = pula sem trava; existe DIVERGENTE =
-- RAISE mandando rodar o _down_drop; CREATE OR REPLACE da funcao devolve o texto real depois de um _down.
--
-- Deploy: BANCO ANTES DO SITE (a tela nova so filtra; o servidor e quem garante). Site velho + banco novo: NCM com ponto de 8 numeros grava
-- normalizado; o resto e recusado com P0001 (nada grava pela metade: o UPDATE inteiro e desfeito). Ordem: 100000 -> 110000 -> 120000.
-- Aplicar: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <arquivo>. Volta LIFO: SITE -> 120000_down -> 110000_down -> 100000_down.
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['modelos', 'artigos', 'aviamentos'] LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = t AND column_name = 'ncm' AND data_type = 'text') THEN
      RAISE EXCEPTION 'ncm_oito_digitos: public.%.ncm (text) nao existe', t USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_ncm_oito_digitos()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_d text;
BEGIN
  -- porta de sistema: so os _down da limpeza ligam (por transacao) para devolver o valor antigo com ponto
  IF current_setting('app.ncm_sistema', true) = 'on' THEN
    RETURN NEW;
  END IF;
  -- UPDATE que nao muda o NCM: nunca reescreve nem valida (valor antigo invalido nao bloqueia o resto; a trava da Integracao nao dispara)
  IF TG_OP = 'UPDATE' AND NEW.ncm IS NOT DISTINCT FROM OLD.ncm THEN
    RETURN NEW;
  END IF;
  IF NEW.ncm IS NULL THEN
    RETURN NEW;
  END IF;
  -- vazio / so espaco (inclui tab, quebra de linha e espaco sem quebra) = NULL
  IF NEW.ncm ~ '^[[:space:] ]*$' THEN
    NEW.ncm := NULL;
    RETURN NEW;
  END IF;
  v_d := regexp_replace(NEW.ncm, '[^0-9]', '', 'g');
  IF v_d !~ '^[0-9]{8}$' THEN
    RAISE EXCEPTION 'ncm_invalido: precisa ter 8 numeros' USING ERRCODE = 'P0001';
  END IF;
  NEW.ncm := v_d;
  RETURN NEW;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_ncm_oito_digitos() FROM PUBLIC, anon, authenticated;

-- 3 gatilhos (guarda definition-aware; NUNCA DROP na ida)
DO $trg$
DECLARE
  t text;
  v_att text;
BEGIN
  FOREACH t IN ARRAY ARRAY['modelos', 'artigos', 'aviamentos'] LOOP
    SELECT a.attnum::text INTO v_att
      FROM pg_attribute a WHERE a.attrelid = ('public.' || t)::regclass AND a.attname = 'ncm' AND NOT a.attisdropped;
    IF EXISTS (SELECT 1 FROM pg_trigger g
                WHERE g.tgrelid = ('public.' || t)::regclass AND g.tgname = 'trg_ncm_digitos' AND NOT g.tgisinternal
                  AND g.tgenabled = 'O' AND g.tgfoid = 'public.fn_ncm_oito_digitos()'::regprocedure
                  AND g.tgtype = 23 AND g.tgnargs = 0 AND g.tgattr::text = v_att) THEN
      CONTINUE;  -- ja existe IDENTICO (reaplicacao): nada a fazer, sem trava
    END IF;
    IF EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = ('public.' || t)::regclass AND g.tgname = 'trg_ncm_digitos' AND NOT g.tgisinternal) THEN
      RAISE EXCEPTION 'ncm_oito_digitos: trg_ncm_digitos em % existe divergente (desabilitado ou outra funcao/evento/coluna) - rode o _down_drop e reaplique a ida em horario calmo', t
        USING ERRCODE = 'P0001';
    END IF;
    EXECUTE format(
      'CREATE TRIGGER trg_ncm_digitos BEFORE INSERT OR UPDATE OF ncm ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_ncm_oito_digitos()', t);
  END LOOP;
END
$trg$;

COMMENT ON COLUMN public.modelos.ncm IS 'NCM: so 8 numeros (gatilho trg_ncm_digitos)';
COMMENT ON COLUMN public.artigos.ncm IS 'NCM: so 8 numeros (gatilho trg_ncm_digitos)';
COMMENT ON COLUMN public.aviamentos.ncm IS 'NCM: so 8 numeros (gatilho trg_ncm_digitos)';

-- pos-condicao: funcao fechada (sem PUBLIC/anon/authenticated), INVOKER, e os 3 gatilhos identicos
DO $pos$
DECLARE
  t text;
  v_acl text;
BEGIN
  SELECT p.proacl::text INTO v_acl FROM pg_proc p WHERE p.oid = 'public.fn_ncm_oito_digitos()'::regprocedure;
  IF has_function_privilege('anon', 'public.fn_ncm_oito_digitos()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_ncm_oito_digitos()', 'EXECUTE')
     OR coalesce(v_acl, '=X') ~ '(^|[{,])=' THEN
    RAISE EXCEPTION 'ncm_oito_digitos_pos: EXECUTE de fn_ncm_oito_digitos ainda aberto (acl %)', v_acl USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = 'public.fn_ncm_oito_digitos()'::regprocedure) THEN
    RAISE EXCEPTION 'ncm_oito_digitos_pos: fn_ncm_oito_digitos tem de ser SECURITY INVOKER' USING ERRCODE = 'P0001';
  END IF;
  FOREACH t IN ARRAY ARRAY['modelos', 'artigos', 'aviamentos'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger g
                    WHERE g.tgrelid = ('public.' || t)::regclass AND g.tgname = 'trg_ncm_digitos' AND NOT g.tgisinternal
                      AND g.tgenabled = 'O' AND g.tgtype = 23) THEN
      RAISE EXCEPTION 'ncm_oito_digitos_pos: trg_ncm_digitos ausente em %', t USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

COMMIT;
