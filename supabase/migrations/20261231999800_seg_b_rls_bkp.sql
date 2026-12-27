-- SEGURANCA DO DEPLOY E, PARTE (b) - Tarefa 1: tabelas de backup `_bkp_*` com RLS e trava "toda tabela de public tem RLS" (20261231999800).
-- O FURO (medido na copia local em 27/dez, dentro de ROLLBACK): 5 tabelas de backup nasceram sem RLS e com SELECT/INSERT/UPDATE/DELETE para
--   `authenticated` (script de consulta; `CREATE TABLE ... (LIKE ...)` herda a ACL padrao e nao liga RLS). Um usuario comum de uma loja leu e APAGOU linhas
--   de backup de outra loja (`_bkp_msm_dup_20261113`: 3 linhas da Ave Rara apagadas por usuario da Delight). Na copia as 5 sem RLS sao
--   `_bkp_msm_dup_20261113` e `_bkp_vagas_fantasma_2026_11_09_{ids,materiais,slots,variantes}`; a producao e desconhecida (o Passo 0 do kit confere).
-- O QUE FAZ (nenhuma funcao criada ou redefinida; so catalogo):
--   (a) laco por PADRAO, nao por 5 nomes: toda tabela de `public` (comum ou particionada) cujo nome comeca com `_bkp_` e que esta sem RLS recebe
--       ALTER TABLE ... ENABLE ROW LEVEL SECURITY. SEM policy: so o dono do banco e o service_role leem (o app nunca le backup). Tabela ausente nao e erro;
--       reaplicar nao muda nada. Os grants antigos ficam como estao (sem policy, a RLS ja devolve 0 linhas e nao deixa mudar nada).
--   (b) pos-condicao: nenhuma tabela de `public` sem RLS. Se sobrar alguma que NAO e `_bkp_`, RAISE 'segb800_tabela_sem_rls: <lista>' e a migration inteira
--       desfaz (BEGIN...COMMIT): ela nao tranca as cegas uma tabela que nao conhece (pode ter policy ou uso que nao enxergamos). PARE e olhe a lista.
-- DROP das `_bkp_*` NAO e desta entrega (fica na faxina agendada entre o Deploy E e o F).
-- TRAVAS / JANELA: ENABLE ROW LEVEL SECURITY pega ACCESS EXCLUSIVE so nas tabelas `_bkp_*` (ninguem as le); lock_timeout 3s. Nada em auth/storage/realtime. Qualquer hora.
--   Banco ANTES do site (nao muda nada que o site use).
-- VOLTA: supabase/rollback/20261231999800_seg_b_rls_bkp_down.sql e SO comentario: a volta NAO reabre tabela de backup (reabrir seria devolver o furo);
--   nao ha _down_drop (nada foi criado).
-- Como alguem fura esta trava? Criando outra tabela de backup por script de consulta, sem RLS: o anti-drift de tests/integration/seg-b-rls-todas.test.ts
--   pega na copia e o Passo 0 de todo kit lista tabelas sem RLS em producao (regra em docs/regras/seguranca.md e deploys-e-volta.md, Tarefa 13).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $segb800$
DECLARE
  r record;
  v_sobra text;
BEGIN
  FOR r IN
    SELECT c.relname
      FROM pg_class c
     WHERE c.relnamespace = 'public'::regnamespace
       AND c.relkind IN ('r', 'p')
       AND c.relname LIKE '\_bkp\_%'
       AND NOT c.relrowsecurity
     ORDER BY c.relname
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', 'public', r.relname);
  END LOOP;

  SELECT string_agg(c.relname::text, ', ' ORDER BY c.relname)
    INTO v_sobra
    FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace
     AND c.relkind IN ('r', 'p')
     AND NOT c.relrowsecurity;
  IF v_sobra IS NOT NULL THEN
    RAISE EXCEPTION 'segb800_tabela_sem_rls: %', v_sobra USING ERRCODE = 'P0001';
  END IF;
END
$segb800$;

COMMIT;
