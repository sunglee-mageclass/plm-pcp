-- DROP opcional das colunas tenant_config.kanban_transicoes e revenda_kanban_transicoes ("pode ir para" por coluna) e dos CHECK tenant_config_kanban_transicoes_chk / tenant_config_revenda_kanban_transicoes_chk.
-- Rode SO depois do _down (20261231460000_corvo_transicoes_down.sql: salvar_config_loja sem citar as colunas), com o SITE ja voltado e SEM nenhuma outra funcao citando kanban_transicoes.
-- APAGA dado (a lista que cada loja configurou). Exige confirmacao na MESMA sessao do arquivo (SET LOCAL nao vale fora de transacao):
-- Exemplo: psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_kanban_transicoes='sim'" -f supabase/rollback/20261231460000_corvo_transicoes_down_drop.sql
-- Nao fixa o md5 da funcao (o _down pode ter parado na 460000 ou ja ter sido seguido do _down da 400000): a guarda e "a funcao nao e o texto desta migration" + "nenhuma funcao cita kanban_transicoes".
-- Trava: AccessExclusive em public.tenant_config por ms (todo portao de modulo/RLS le esta tabela): lock_timeout 1500ms, ate 3x. HORARIO CALMO.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  n text;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_kanban_transicoes', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'corvo460_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_kanban_transicoes=''sim''" -f <arquivo> (APAGA o "pode ir para" configurado por loja)' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
  IF v IS NOT DISTINCT FROM '75dc8381110529fe3300f4d0e87c2c6f' THEN
    RAISE EXCEPTION 'corvo460_down_drop: rode o _down antes (salvar_config_loja ainda e o texto da 460000; md5 %)', v USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.prosrc ~ 'kanban_transicoes';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'corvo460_down_drop: funcoes ainda citam kanban_transicoes (%) - desfaca-as antes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DO $drop$
DECLARE
  i int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname IN ('kanban_transicoes', 'revenda_kanban_transicoes') AND NOT attisdropped)
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.tenant_config'::regclass AND conname IN ('tenant_config_kanban_transicoes_chk', 'tenant_config_revenda_kanban_transicoes_chk')) THEN
    RETURN;
  END IF;
  FOR i IN 1..3 LOOP
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      LOCK TABLE public.tenant_config IN ACCESS EXCLUSIVE MODE;
      ALTER TABLE public.tenant_config
        DROP CONSTRAINT IF EXISTS tenant_config_kanban_transicoes_chk,
        DROP CONSTRAINT IF EXISTS tenant_config_revenda_kanban_transicoes_chk,
        DROP COLUMN IF EXISTS kanban_transicoes,
        DROP COLUMN IF EXISTS revenda_kanban_transicoes;
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      IF i = 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

NOTIFY pgrst, 'reload schema';

COMMIT;
