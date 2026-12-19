-- Apaga as 5 funcoes NOVAS da 20261231700000_explosao_baixa_ao_salvar (_explosao_baixa_foto / _conta / _divergencia / explosao_baixa_divergencias / _registrar). OPCIONAL: so depois do
-- 20261231700000_explosao_baixa_ao_salvar_down.sql, que as deixa no catalogo INERTES (nada as chama). Quem precisa deste arquivo: o _down_drop da 610000 da Auditoria recusa (audg610x_em_uso)
-- enquanto a _explosao_baixa_registrar existir, porque ela cita a _audit_acao; apagar a Auditoria inteira = _down da 700000 -> ESTE -> _down_drop da 610000.
-- So catalogo (DROP FUNCTION; nenhuma tabela, nenhum dado). Horario normal, ms. Idempotente: sem as funcoes, nada acontece.
-- Guarda (P0001, nada e apagado): bxe700x_viva = alguma das 5 funcoes trocadas ainda esta no texto da 700000 (rode antes o _down); bxe700x_texto = uma das 5 novas existe com texto diferente do
-- da 700000 (outra frente mexeu); bxe700x_em_uso = outra funcao de public cita uma das 5 (o comentario conta).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  r record;
  v text;
  n int;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', '220e8dc770609975faa51f15d21a226b'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', 'dda4d222f3117ee89d33b27215aeecb1'),
      ('public.salvar_explosao_metragem(uuid,jsonb,integer)', '8ef396958f9307dd1113edc0adcc94d6'),
      ('public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)', '367e4c76b6881f3bd0ffbd0376c916a2'),
      ('public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)', 'dcecd52a92d317b42a0e749a6d6e27f8')
    ) AS t(sig, depois)
  LOOP
    IF to_regprocedure(r.sig) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure(r.sig))) = r.depois THEN
      RAISE EXCEPTION 'bxe700x_viva: % ainda esta no texto da 700000 - rode antes o _down da 700000', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  FOR r IN SELECT * FROM (VALUES
      ('public._explosao_baixa_foto(uuid)', 'e923923954fef22f0c6b45939f3cdd9a'),
      ('public._explosao_baixa_conta(uuid[])', '4ec2357d2fca48ba7045ce2fd3317b30'),
      ('public._explosao_baixa_divergencia(uuid)', 'be7d5ef97877bc79bff1a3b2e5ee2dbf'),
      ('public.explosao_baixa_divergencias()', 'a944027e839848bb171daba24c07bfd4'),
      ('public._explosao_baixa_registrar(uuid,boolean,jsonb,jsonb,jsonb)', '4055b78466a9a9b1fa4b32bdb1c8e97a')
    ) AS t(sig, depois)
  LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.depois THEN
        RAISE EXCEPTION 'bxe700x_texto: % com texto inesperado (md5 %) - outra frente mexeu; nada foi apagado', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;

  SELECT count(*) INTO n
    FROM pg_proc p
    JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname = 'public'
     AND p.prokind = 'f'
     AND p.prosrc ~ '\y(_explosao_baixa_(foto|conta|divergencia|registrar)|explosao_baixa_divergencias)\y'
     AND p.oid NOT IN (SELECT to_regprocedure(s.sig)::oid FROM (VALUES
      ('public._explosao_baixa_foto(uuid)'),
      ('public._explosao_baixa_conta(uuid[])'),
      ('public._explosao_baixa_divergencia(uuid)'),
      ('public.explosao_baixa_divergencias()'),
      ('public._explosao_baixa_registrar(uuid,boolean,jsonb,jsonb,jsonb)')
       ) AS s(sig) WHERE to_regprocedure(s.sig) IS NOT NULL);
  IF n > 0 THEN
    RAISE EXCEPTION 'bxe700x_em_uso: % funcao(oes) de public ainda citam as funcoes da baixa; nada foi apagado', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public._explosao_baixa_registrar(uuid,boolean,jsonb,jsonb,jsonb);
DROP FUNCTION IF EXISTS public.explosao_baixa_divergencias();
DROP FUNCTION IF EXISTS public._explosao_baixa_divergencia(uuid);
DROP FUNCTION IF EXISTS public._explosao_baixa_conta(uuid[]);
DROP FUNCTION IF EXISTS public._explosao_baixa_foto(uuid);

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._explosao_baixa_foto(uuid)'),
      ('public._explosao_baixa_conta(uuid[])'),
      ('public._explosao_baixa_divergencia(uuid)'),
      ('public.explosao_baixa_divergencias()'),
      ('public._explosao_baixa_registrar(uuid,boolean,jsonb,jsonb,jsonb)')
    ) AS t(sig)
  LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      RAISE EXCEPTION 'bxe700x_pos: % ainda existe depois do DROP', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
