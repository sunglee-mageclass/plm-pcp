-- Task 11.5 (fechamento — I2): GATILHOS que fecham a escrita DIRETA pela API nas permissoes de preco/fechamento e em users.papel_id.
-- Modelo B (criterio = current_user, decisao do plano secao 5): o caminho legitimo e a RPC DEFINER (set_user_permissions, salvar_papel,
-- definir_papel_usuario: current_user = postgres, passam; elas checam a delegacao). As 2 funcoes de gatilho vieram da 160000.
--
--   user_permissions, papel_permissoes -> fn_preco_perm_so_rpc()  : BEFORE INSERT OR UPDATE OR DELETE ROW (tgtype 31, medido na copia)
--   users                              -> fn_papel_so_por_rpc()   : BEFORE INSERT OR UPDATE OF papel_id ROW (tgtype 23, tgattr = [papel_id]; medido)
--
-- Nome 'trg_aab_*' fica logo depois de set_tenant_id_trg e antes de trg_exportar_dados_perm_*/trg_integracao_perm_*/users_prevent_self_role_change
-- (ordem alfabetica; conferido em teste). users e hot path (UPDATE de ultimo acesso etc.): o gatilho e SO `UPDATE OF papel_id`, nao todo UPDATE.
--
-- TRAVA (I1): CREATE TRIGGER pega SO ShareRowExclusive na PROPRIA tabela ate o fim da transacao. NUNCA DROP TRIGGER na ida (DROP, mesmo IF
-- EXISTS de gatilho inexistente, pega AccessExclusive em ~23 tabelas de auth/storage/realtime via supautils e trava o LOGIN). Por isso este
-- arquivo NAO tem BEGIN/COMMIT externo: cada tabela e um DO proprio (transacao propria sob psql -f em autocommit) e solta o lock ao terminar.
-- Cada DO: guard DEFINITION-AWARE em pg_trigger (pula so se ja existe ATIVO, com a MESMA funcao, tgtype e coluna; existe divergente = RAISE
-- ruidoso), lock_timeout 1500ms e ate 3 tentativas com pg_sleep(1), restaurando o lock_timeout. 55P03 apos as 3 = rode o arquivo de novo
-- (horario calmo). Idempotente: reaplicar nao faz nada. Aplicar com `psql -v ON_ERROR_STOP=1 -f` (nunca -1, que reabriria uma transacao unica).
-- Ida: SO 3 CREATE TRIGGER. Inverso: rollback/20261221161000_..._down_drop.sql (DROP TRIGGER, horario calmo). O NEUTRALIZAR (freio sem trava)
-- e o 20261221160000_down (as funcoes viram RETURN coalesce(NEW, OLD) e os gatilhos ficam inertes).

-- Pre-condicao: a 160000 (Task 11.5) tem de estar aplicada — as 2 funcoes existem e NAO estao neutralizadas.
DO $pre_gat$
DECLARE
  v_def text;
  f text;
  m text;
BEGIN
  FOR f, m IN SELECT * FROM (VALUES ('public.fn_preco_perm_so_rpc()', 'preco_sem_delegacao'), ('public.fn_papel_so_por_rpc()', 'papel_so_por_rpc')) x(f, m) LOOP
    IF to_regprocedure(f) IS NULL THEN
      RAISE EXCEPTION 'fechamento 11.5: % nao existe - aplique a 20261221160000 antes', f USING ERRCODE = 'P0001';
    END IF;
    SELECT prosrc INTO v_def FROM pg_proc WHERE oid = to_regprocedure(f);  -- so o CORPO (o nome da funcao no cabecalho do functiondef casaria sempre)
    IF position(m IN v_def) = 0 THEN
      RAISE EXCEPTION 'fechamento 11.5: % esta neutralizada (o _down da 160000 rodou) - reaplique a 20261221160000 antes', f USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END $pre_gat$;

-- user_permissions
DO $trg_user_permissions$
DECLARE
  v_ok boolean;      -- gatilho ja existe IDENTICO (ativo, funcao certa, tgtype 31, mesmos argumentos)
  v_existe boolean;  -- existe algum gatilho com esse nome (identico ou nao)
  v_lt text;
  v_tent int := 0;
BEGIN
  SELECT
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.user_permissions'::regclass AND tgname = 'trg_aab_preco_perm_so_rpc' AND NOT tgisinternal),
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.user_permissions'::regclass AND tgname = 'trg_aab_preco_perm_so_rpc' AND NOT tgisinternal
              AND tgenabled = 'O' AND tgfoid = 'public.fn_preco_perm_so_rpc()'::regprocedure AND tgtype = 31
              AND tgnargs = 0)
    INTO v_existe, v_ok;
  IF v_ok THEN
    RETURN;  -- ja existe IDENTICO (reaplicacao): nada a fazer, sem trava.
  END IF;
  IF v_existe THEN
    RAISE EXCEPTION 'fechamento 11.5: trg_aab_preco_perm_so_rpc em user_permissions existe divergente (desabilitado ou outra funcao/evento/coluna) - rode o _down_drop e reaplique a ida em horario calmo' USING ERRCODE = 'P0001';
  END IF;
  v_lt := current_setting('lock_timeout', true);
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      CREATE TRIGGER trg_aab_preco_perm_so_rpc
        BEFORE INSERT OR UPDATE OR DELETE ON public.user_permissions
        FOR EACH ROW EXECUTE FUNCTION public.fn_preco_perm_so_rpc();
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;  -- criado
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;  -- desiste: rode a migration de novo em horario calmo
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $trg_user_permissions$;

-- papel_permissoes
DO $trg_papel_permissoes$
DECLARE
  v_ok boolean;      -- gatilho ja existe IDENTICO (ativo, funcao certa, tgtype 31, mesmos argumentos)
  v_existe boolean;  -- existe algum gatilho com esse nome (identico ou nao)
  v_lt text;
  v_tent int := 0;
BEGIN
  SELECT
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.papel_permissoes'::regclass AND tgname = 'trg_aab_preco_perm_so_rpc' AND NOT tgisinternal),
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.papel_permissoes'::regclass AND tgname = 'trg_aab_preco_perm_so_rpc' AND NOT tgisinternal
              AND tgenabled = 'O' AND tgfoid = 'public.fn_preco_perm_so_rpc()'::regprocedure AND tgtype = 31
              AND tgnargs = 0)
    INTO v_existe, v_ok;
  IF v_ok THEN
    RETURN;  -- ja existe IDENTICO (reaplicacao): nada a fazer, sem trava.
  END IF;
  IF v_existe THEN
    RAISE EXCEPTION 'fechamento 11.5: trg_aab_preco_perm_so_rpc em papel_permissoes existe divergente (desabilitado ou outra funcao/evento/coluna) - rode o _down_drop e reaplique a ida em horario calmo' USING ERRCODE = 'P0001';
  END IF;
  v_lt := current_setting('lock_timeout', true);
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      CREATE TRIGGER trg_aab_preco_perm_so_rpc
        BEFORE INSERT OR UPDATE OR DELETE ON public.papel_permissoes
        FOR EACH ROW EXECUTE FUNCTION public.fn_preco_perm_so_rpc();
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;  -- criado
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;  -- desiste: rode a migration de novo em horario calmo
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $trg_papel_permissoes$;

-- users
DO $trg_users$
DECLARE
  v_ok boolean;      -- gatilho ja existe IDENTICO (ativo, funcao certa, tgtype 23, mesmos argumentos e coluna do UPDATE OF = papel_id)
  v_existe boolean;  -- existe algum gatilho com esse nome (identico ou nao)
  v_lt text;
  v_tent int := 0;
BEGIN
  SELECT
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.users'::regclass AND tgname = 'trg_aab_papel_so_rpc' AND NOT tgisinternal),
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.users'::regclass AND tgname = 'trg_aab_papel_so_rpc' AND NOT tgisinternal
              AND tgenabled = 'O' AND tgfoid = 'public.fn_papel_so_por_rpc()'::regprocedure AND tgtype = 23
              AND tgnargs = 0
              AND tgattr::text = (SELECT attnum::text FROM pg_attribute WHERE attrelid = 'public.users'::regclass AND attname = 'papel_id' AND NOT attisdropped))  -- tgattr (int2vector) em texto = 'N': so a coluna papel_id
    INTO v_existe, v_ok;
  IF v_ok THEN
    RETURN;  -- ja existe IDENTICO (reaplicacao): nada a fazer, sem trava.
  END IF;
  IF v_existe THEN
    RAISE EXCEPTION 'fechamento 11.5: trg_aab_papel_so_rpc em users existe divergente (desabilitado ou outra funcao/evento/coluna) - rode o _down_drop e reaplique a ida em horario calmo' USING ERRCODE = 'P0001';
  END IF;
  v_lt := current_setting('lock_timeout', true);
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      CREATE TRIGGER trg_aab_papel_so_rpc
        BEFORE INSERT OR UPDATE OF papel_id ON public.users
        FOR EACH ROW EXECUTE FUNCTION public.fn_papel_so_por_rpc();
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;  -- criado
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;  -- desiste: rode a migration de novo em horario calmo
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $trg_users$;
