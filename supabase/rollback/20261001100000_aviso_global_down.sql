-- INVERSO de supabase/migrations/20261001100000_aviso_global.sql (Aviso Global).
-- ⚠️ APAGA o histórico de avisos (a tabela inteira; policies e permissões vão junto). Só em emergência, com OK do
-- dono: o volta-producao.sh do plano exporta os avisos para CSV ANTES. Tire do ar antes o front que lê a tabela? Não
-- precisa: sem a tabela, a faixa some em silêncio (useAvisosGlobais engole o erro) e a tela Avisos mostra o erro.
-- Idempotente (DROP ... IF EXISTS). O DROP TABLE pega AccessExclusive SÓ na própria tabela: as policies somem junto
-- SEM disparar o hook `supautils.policy_grants` (provado na cópia 24/set: DROP TABLE c/ policy = 0 travas em
-- auth/storage/realtime; só CREATE/ALTER/DROP POLICY explícito dispara). Os SET LOCAL ficam para o DROP não
-- enfileirar atrás de leitores da própria tabela.
BEGIN;
SET LOCAL lock_timeout = '500ms';
SET LOCAL transaction_timeout = '3s';

DROP TABLE IF EXISTS public.avisos_globais;

DO $$
BEGIN
  IF to_regclass('public.avisos_globais') IS NOT NULL THEN
    RAISE EXCEPTION 'aviso global (inverso): public.avisos_globais ainda existe';
  END IF;
END
$$;

COMMIT;
