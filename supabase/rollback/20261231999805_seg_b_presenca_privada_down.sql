-- Inverso (FREIO) de supabase/migrations/20261231999805_seg_b_presenca_privada.sql: apaga as 2 policies de `realtime.messages` (segb_canal_loja_sel e segb_canal_loja_ins).
--   Sem as policies, o canal PRIVADO volta a ser negado para todos (fail-closed): a presenca do site NOVO some (aneis/setas), nenhum dado e afetado; o site ANTIGO (canais publicos) nao muda.
--   Por isso a ordem e LIFO: SITE primeiro (volta para o antigo), depois este arquivo. As 2 funcoes (`colab_nomes`, `_colab_nomes_core`) FICAM, inertes: so leem e nada as chama no site antigo.
--   Para apagar tambem as funcoes: supabase/rollback/20261231999805_seg_b_presenca_privada_down_drop.sql (separado, opcional).
--   Nao mexe em nenhuma outra policy de `realtime.messages` (so as 2 pelo nome). Idempotente: sem as policies, nao pede trava nenhuma.
-- TRAVAS: o DROP POLICY dispara o mesmo hook da ida = ACCESS EXCLUSIVE em `realtime.messages` e em 16 tabelas de `auth` ate o COMMIT. HORARIO CALMO; 55P03 ou 40P01 = nada mudou, rodar de novo.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL transaction_timeout = '30s';

DO $pol$
DECLARE
  r record;
  v_n integer;
BEGIN
  IF to_regclass('realtime.messages') IS NULL THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'realtime' AND p.tablename = 'messages' AND p.policyname IN ('segb_canal_loja_sel', 'segb_canal_loja_ins')) THEN
    SET LOCAL lock_timeout = '1s';
    LOCK TABLE realtime.messages IN ACCESS EXCLUSIVE MODE;
    FOR r IN SELECT t.nome FROM (VALUES ('segb_canal_loja_sel'), ('segb_canal_loja_ins')) AS t(nome) LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON realtime.messages', r.nome);
    END LOOP;
  END IF;
  SELECT count(*)::integer INTO v_n FROM pg_policies p WHERE p.schemaname = 'realtime' AND p.tablename = 'messages' AND p.policyname IN ('segb_canal_loja_sel', 'segb_canal_loja_ins');
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'segb805_down: as policies de canal por loja ainda existem (%)', v_n USING ERRCODE = 'P0001';
  END IF;
END
$pol$;

COMMIT;
