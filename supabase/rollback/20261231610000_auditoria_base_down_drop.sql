-- Volta COMPLETA da 20261231610000_auditoria_base (OPCIONAL, DEPOIS do _down, em HORARIO CALMO): apaga as 7 funcoes, a tabela audit_falhas e as 6 colunas novas de audit_log.
-- ATENCAO: os VALORES gravados nas 6 colunas (verbo, modelo_id, rotulo, origem, motivo, salvar_id) e as linhas de audit_falhas SE PERDEM - por isso pede confirmacao:
--   SET app.confirmo_apagar_auditoria_base = 'sim';   (na MESMA sessao, antes de rodar o arquivo; GUC de SESSAO, nao SET LOCAL)
-- DROP COLUMN toma ACCESS EXCLUSIVE em audit_log ate o COMMIT (lock_timeout 1500ms: 55P03 = nada mudou, rode de novo). Recusas (P0001, NADA muda):
--   sem a confirmacao (`audg610x_confirma`); a 620000 ainda viva (`audg610x_620_viva`); a chave ligada (`audg610x_690_viva`); outra funcao de public citando uma das 7 funcoes ou audit_falhas -
--   varre o prosrc, COMENTARIOS inclusive (`audg610x_em_uso`: desfaca antes quem as usa - os gatilhos novos, a passagem do passado);
--   a RPC de leitura `auditoria_listar` (Task 4) ou outra funcao de public que LE as colunas novas de audit_log (cita audit_log e `verbo`/`salvar_id`, ou `audit_log.modelo_id|origem|motivo|rotulo`) -
--   `audg610x_leitor`: o DROP COLUMN passaria calado e a leitura quebraria depois com 42703 (as funcoes antigas que usam `origem`/`motivo`/`rotulo` como apelido de OUTRA coisa - os extratos, o historico do produto - nao acusam);
--   indice de audit_log citando uma das 6 colunas (`audg610x_indice`: rode antes o _down_drop da 660000).
-- Idempotente. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
  n bigint;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_auditoria_base', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'audg610x_confirma: apagar as colunas e a tabela PERDE os valores gravados; confirme com SET app.confirmo_apagar_auditoria_base = ''sim'' (sessao) - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_audit()') IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure('public.fn_audit()'))) = '2b907aa7457ce5b39c94fa80b5f56ce1' THEN
    RAISE EXCEPTION 'audg610x_620_viva: o fn_audit ainda esta no texto da 620000 - rode o 20261231620000_auditoria_gravadores_down antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._audit_evento_secao(uuid,uuid,text,text,jsonb)') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public._audit_evento_secao(uuid,uuid,text,text,jsonb)'))) = '84e7fd337f910eee2ecf7b8e2f08e484' THEN
    RAISE EXCEPTION 'audg610x_620_viva: o _audit_evento_secao ainda esta no texto da 620000 - rode o 20261231620000_auditoria_gravadores_down antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._audit_exige_ator()') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public._audit_exige_ator()'))) = 'fafd37b7ffdfbeccd2c04fb39a207c9a' THEN
    RAISE EXCEPTION 'audg610x_690_viva: a chave _audit_exige_ator esta LIGADA - rode o 20261231690000_auditoria_exige_ator_down antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname NOT IN ('_audit_vira', '_audit_verbo', '_audit_critica', '_audit_ficha', '_audit_exige_ator', '_audit_autor', '_audit_acao')
     AND p.prosrc ~ '(_audit_(vira|verbo|critica|ficha|exige_ator|autor|acao)|audit_falhas)\y';
  IF n > 0 THEN
    RAISE EXCEPTION 'audg610x_em_uso: % funcao(oes) de public ainda citam as funcoes/tabela desta base - desfaca-as antes; nada foi mudado', n USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname NOT IN ('_audit_vira', '_audit_verbo', '_audit_critica', '_audit_ficha', '_audit_exige_ator', '_audit_autor', '_audit_acao')
     AND NOT coalesce(CASE p.oid
           WHEN to_regprocedure('public.fn_audit()') THEN md5(pg_get_functiondef(p.oid)) = '63e5855f24d17914aef609e35ffc499b'
           WHEN to_regprocedure('public._audit_evento_secao(uuid,uuid,text,text,jsonb)') THEN md5(pg_get_functiondef(p.oid)) = 'b102e335029fcd1e14bdb6369ffef74a'
         END, false)
     AND (p.proname = 'auditoria_listar'
          OR (p.prosrc ~ 'audit_log' AND (p.prosrc ~ '\y(verbo|salvar_id)\y' OR p.prosrc ~ 'audit_log\s*\.\s*(modelo_id|origem|motivo|rotulo)\y')));
  IF n > 0 THEN
    RAISE EXCEPTION 'audg610x_leitor: % funcao(oes) de public leem as colunas novas de audit_log (ex.: auditoria_listar) - desfaca-as antes; nada foi mudado', n USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO n FROM pg_indexes
   WHERE schemaname = 'public' AND tablename = 'audit_log' AND indexdef ~ '(verbo|modelo_id|rotulo|origem|motivo|salvar_id)';
  IF n > 0 THEN
    RAISE EXCEPTION 'audg610x_indice: % indice(s) de audit_log citam as colunas novas - rode antes o _down_drop da 660000; nada foi mudado', n USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.audit_falhas') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.audit_falhas' INTO n;
    RAISE NOTICE 'audg610x: % linha(s) de audit_falhas serao apagadas', n;
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public._audit_acao(text, text, text, uuid, uuid, text, jsonb, boolean);
DROP FUNCTION IF EXISTS public._audit_autor();
DROP FUNCTION IF EXISTS public._audit_exige_ator();
DROP FUNCTION IF EXISTS public._audit_ficha(jsonb);
DROP FUNCTION IF EXISTS public._audit_critica(text, text);
DROP FUNCTION IF EXISTS public._audit_verbo(text, text, jsonb);
DROP FUNCTION IF EXISTS public._audit_vira(jsonb, text);
DROP TABLE IF EXISTS public.audit_falhas;
ALTER TABLE public.audit_log
  DROP COLUMN IF EXISTS verbo,
  DROP COLUMN IF EXISTS modelo_id,
  DROP COLUMN IF EXISTS rotulo,
  DROP COLUMN IF EXISTS origem,
  DROP COLUMN IF EXISTS motivo,
  DROP COLUMN IF EXISTS salvar_id;

DO $pos$
BEGIN
  IF to_regclass('public.audit_falhas') IS NOT NULL OR to_regprocedure('public._audit_verbo(text,text,jsonb)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'audit_log'
                  AND column_name IN ('verbo', 'modelo_id', 'rotulo', 'origem', 'motivo', 'salvar_id')) THEN
    RAISE EXCEPTION 'audg610x_pos: ficou algo da base (tabela, funcao ou coluna)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
