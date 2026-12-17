-- DROP do gatilho e da funcao da guarda da proporcao x marca (E1, I-1) - complemento de supabase/rollback/20261231340000_e1_proporcao_marca_down.sql.
-- Rodar SO depois do 20261231340000_e1_proporcao_marca_down.sql (funcao NEUTRA) e em HORARIO CALMO: DROP TRIGGER toma AccessExclusive em public.modelos (a tabela mais quente; transacao curtissima; lock_timeout 1500ms:
-- 55P03 = nada mudou, rodar de novo; a guarda ja esta NEUTRA, entao repetir nao deixa nada ligado). ATENCAO: o DROP TRIGGER, onde o supautils esta carregado (producao e a copia), prende ainda ~23 tabelas de
-- auth/storage/realtime ate o COMMIT (o login pode esperar durante a transacao): HORARIO CALMO obrigatorio. Apaga o gatilho trg_e1_proporcao_marca e a funcao fn_e1_proporcao_marca(). Nenhum dado, tabela ou coluna
-- de negocio e tocado: NADA a perder. Idempotente (IF EXISTS). Ordem LIFO entre os _down_drop: este vem ANTES do 20261231180000_e1_trava_down_drop (nenhum depende do outro; a funcao so e plpgsql).
-- Guarda: a funcao tem de estar ausente ou NEUTRA (DEPOIS = a guarda ainda esta ligada: rode o _down antes = P0001 e1prop_down_drop); o gatilho (se existe) na definicao da ida; outra coisa = P0001, nada muda.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public.fn_e1_proporcao_marca()')));
  IF v IS NOT NULL AND v <> '33c9ade76cf2189634f394f55a4ccff1' THEN
    RAISE EXCEPTION 'e1prop_down_drop: rode o 20261231340000_e1_proporcao_marca_down antes (public.fn_e1_proporcao_marca() esta com md5 %)', v USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') INTO v FROM pg_trigger t
   WHERE t.tgname = 'trg_e1_proporcao_marca' AND t.tgrelid = to_regclass('public.modelos') AND NOT t.tgisinternal;
  IF v IS NOT NULL AND v <> 'CREATE CONSTRAINT TRIGGER trg_e1_proporcao_marca AFTER UPDATE OF proporcoes ON modelos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((old.proporcoes IS DISTINCT FROM new.proporcoes)) EXECUTE FUNCTION fn_e1_proporcao_marca()' THEN
    RAISE EXCEPTION 'e1prop_down_drop: gatilho trg_e1_proporcao_marca com definicao inesperada (%) - nao apago', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP TRIGGER IF EXISTS trg_e1_proporcao_marca ON public.modelos;

DROP FUNCTION IF EXISTS public.fn_e1_proporcao_marca();

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_e1_proporcao_marca' AND t.tgrelid = to_regclass('public.modelos'))
     OR to_regprocedure('public.fn_e1_proporcao_marca()') IS NOT NULL THEN
    RAISE EXCEPTION 'e1prop_down_drop: pos-condicao falhou (gatilho ou funcao ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
