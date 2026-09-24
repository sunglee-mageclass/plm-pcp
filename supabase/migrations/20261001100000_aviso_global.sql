-- Aviso Global (desenho aprovado pelo dono em 24/set/2026 — spec docs/superpowers/specs/2026-09-24-aviso-global-design.md).
-- O super admin envia um aviso (Informativo ou Manutenção) para todas as lojas ou para lojas escolhidas; cada usuário
-- autenticado lê SÓ os avisos ATIVOS destinados à loja dele. Tabela GLOBAL (sem tenant_id, de propósito): o destino
-- mora em `todas_lojas`/`lojas`.
--
-- ADITIVA: só objetos NOVOS (a tabela, as policies e as permissões DELA). Nenhuma função, gatilho, publicação ou
-- tabela existente é tocada → nada de `_core` (invariante #9 não se aplica: não há função) e nenhuma trava em tabela
-- que o app usa. A entrega ao vivo é por BROADCAST no canal "avisos-globais" (spec §4), por isso a tabela NÃO entra
-- na publicação supabase_realtime.
--
-- ORDEM (dono, 24/set): vai a PRODUÇÃO só DEPOIS da F1 (kanban automático) — o pré-voo da F1 compara a fidelidade
-- produção × cópia e PARARIA com esta tabela a mais. Número > 20260930180000 (coluna da F3.1).
-- Idempotente: CREATE TABLE IF NOT EXISTS + DROP POLICY IF EXISTS/CREATE POLICY + REVOKE/GRANT.
-- Inverso: supabase/rollback/20261001100000_aviso_global_down.sql (apaga o histórico de avisos).
-- As travas de tempo (lock_timeout/transaction_timeout) NÃO ficam no arquivo: o aplica_v2 as injeta logo depois do
-- BEGIN (receita do runbook da F1). Nunca `\i`/`psql -f` dentro de transação de teste.
BEGIN;

CREATE TABLE IF NOT EXISTS public.avisos_globais (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mensagem     text NOT NULL,
  nivel        text NOT NULL,
  todas_lojas  boolean NOT NULL DEFAULT true,
  lojas        uuid[] NOT NULL DEFAULT '{}'::uuid[],
  inicio_em    timestamptz NOT NULL DEFAULT now(),
  expira_em    timestamptz NOT NULL,
  encerrado_em timestamptz,
  criado_por   uuid DEFAULT auth.uid(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT avisos_globais_mensagem_ck CHECK (char_length(btrim(mensagem)) BETWEEN 1 AND 500),
  CONSTRAINT avisos_globais_nivel_ck CHECK (nivel IN ('informativo', 'manutencao')),
  CONSTRAINT avisos_globais_destino_ck CHECK (
    (todas_lojas AND cardinality(lojas) = 0) OR (NOT todas_lojas AND cardinality(lojas) BETWEEN 1 AND 200)
  ),
  CONSTRAINT avisos_globais_lojas_validas_ck CHECK (
    array_position(lojas, NULL) IS NULL
    AND array_position(lojas, '00000000-0000-0000-0000-000000000000'::uuid) IS NULL
  ),
  CONSTRAINT avisos_globais_validade_ck CHECK (expira_em > inicio_em AND expira_em <= inicio_em + interval '7 days')
);

COMMENT ON TABLE public.avisos_globais IS
  'Aviso Global (Admin Mestre > Avisos). Só super admin cria e encerra. Usuário lê só os ATIVOS da loja dele (RLS). Sem tenant_id de propósito: destino em todas_lojas/lojas. Entrega ao vivo por broadcast no canal avisos-globais.';
COMMENT ON COLUMN public.avisos_globais.inicio_em IS
  'Manutenção: início (alvo da contagem regressiva). Informativo: momento do envio.';
COMMENT ON COLUMN public.avisos_globais.encerrado_em IS
  'Preenchido pelo Encerrar agora. Não volta a NULL (policy de UPDATE).';

ALTER TABLE public.avisos_globais ENABLE ROW LEVEL SECURITY;

-- Leitura 1/2 — super admin vê TUDO (lista do Admin: ativos e antigos, de todas as lojas).
DROP POLICY IF EXISTS avisos_globais_super_admin_ler ON public.avisos_globais;
CREATE POLICY avisos_globais_super_admin_ler ON public.avisos_globais
  FOR SELECT TO authenticated
  USING (public.is_super_admin());

-- Leitura 2/2 — qualquer autenticado vê só os ATIVOS destinados à loja dele. Loja inativa (ou usuário sem loja):
-- get_user_tenant_id() devolve o sentinela nil → não lê nem o de "todas as lojas" (suspensão real, invariante #9).
DROP POLICY IF EXISTS avisos_globais_ler_ativos_da_loja ON public.avisos_globais;
CREATE POLICY avisos_globais_ler_ativos_da_loja ON public.avisos_globais
  FOR SELECT TO authenticated
  USING (
    encerrado_em IS NULL
    AND expira_em > now()
    AND public.get_user_tenant_id() <> '00000000-0000-0000-0000-000000000000'::uuid
    AND (todas_lojas OR public.get_user_tenant_id() = ANY (lojas))
  );

-- Criar — só super admin, e o aviso tem de nascer ainda válido.
DROP POLICY IF EXISTS avisos_globais_super_admin_criar ON public.avisos_globais;
CREATE POLICY avisos_globais_super_admin_criar ON public.avisos_globais
  FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin() AND encerrado_em IS NULL AND expira_em > now());

-- Encerrar — só super admin; a única coluna gravável é encerrado_em (GRANT abaixo) e ela não volta a NULL.
DROP POLICY IF EXISTS avisos_globais_super_admin_encerrar ON public.avisos_globais;
CREATE POLICY avisos_globais_super_admin_encerrar ON public.avisos_globais
  FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin() AND encerrado_em IS NOT NULL);

-- Sem policy de DELETE: ninguém apaga pela API (o histórico fica). O default do Supabase dá TUDO a anon/authenticated
-- em tabela nova do public — tira e devolve só o necessário. Colunas: o cliente não forja criado_por/created_at/id
-- nem nasce encerrado; no UPDATE só mexe em encerrado_em.
-- SELECT POR COLUNA (R7 do G-plano): criado_por (quem enviou) não é lido pela API. `lojas` FICA legível: a policy
-- filtraria sem ela, mas o super admin é o MESMO papel `authenticated` e precisa dela (destino na lista do Admin e
-- filtro da faixa pela loja em visualização). Risco aceito: quem lê um aviso vê os UUIDs das outras lojas
-- destinatárias DAQUELE aviso (sem nome nem dado) — spec §7.
REVOKE ALL ON TABLE public.avisos_globais FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, mensagem, nivel, todas_lojas, lojas, inicio_em, expira_em, encerrado_em, created_at)
  ON TABLE public.avisos_globais TO authenticated;
GRANT INSERT (mensagem, nivel, todas_lojas, lojas, inicio_em, expira_em) ON TABLE public.avisos_globais TO authenticated;
GRANT UPDATE (encerrado_em) ON TABLE public.avisos_globais TO authenticated;
GRANT ALL ON TABLE public.avisos_globais TO service_role;

-- Conferência dentro da MESMA transação: se algo saiu diferente, nada fica.
DO $$
BEGIN
  IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.avisos_globais'::regclass) THEN
    RAISE EXCEPTION 'aviso global: RLS desligada em public.avisos_globais';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'avisos_globais') <> 4 THEN
    RAISE EXCEPTION 'aviso global: esperado 4 policies em public.avisos_globais';
  END IF;
  IF has_table_privilege('anon', 'public.avisos_globais', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
    RAISE EXCEPTION 'aviso global: anon com privilégio em public.avisos_globais';
  END IF;
  IF has_table_privilege('authenticated', 'public.avisos_globais', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR NOT has_column_privilege('authenticated', 'public.avisos_globais', 'mensagem', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.avisos_globais', 'lojas', 'SELECT')
     OR has_column_privilege('authenticated', 'public.avisos_globais', 'criado_por', 'SELECT')
     OR has_column_privilege('authenticated', 'public.avisos_globais', 'criado_por', 'INSERT')
     OR has_column_privilege('authenticated', 'public.avisos_globais', 'encerrado_em', 'INSERT')
     OR has_column_privilege('authenticated', 'public.avisos_globais', 'mensagem', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.avisos_globais', 'encerrado_em', 'UPDATE') THEN
    RAISE EXCEPTION 'aviso global: permissões de authenticated diferentes do previsto';
  END IF;
END
$$;

COMMIT;
