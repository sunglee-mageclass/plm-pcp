-- Fechamento de custo e de preco (melhorias do Planejamento, 03/dez/2026; spec docs/superpowers/specs/2026-12-03-fechamento-custo-preco-design.md).
-- Task 1 (banco): so DADOS e PERMISSOES; as RPCs de fechar/reabrir e a trava vem nas tasks seguintes.
--   (1) 6 colunas NULLABLE em public.modelos: custo_fechado_{por,em}, preco_varejo_fechado_{por,em}, preco_atacado_fechado_{por,em}.
--       "Fechado" = *_fechado_por IS NOT NULL. FK dos 3 *_por -> public.users(id) ON DELETE SET NULL (padrao de prova_comentarios).
--       3 CHECKs de par: (por IS NULL) = (em IS NULL) - nunca um sem o outro.
--   (2) Backfill das 2 chaves novas de permissao em user_permissions e papel_permissoes (ver+editar), ON CONFLICT DO NOTHING:
--         criacao_planejamento:fechar_custo <- quem EDITA criacao_planejamento:custos OU criacao_desenvolvimento:custos
--         criacao_planejamento:fechar_preco <- quem EDITA criacao_planejamento:preco_venda OU :preco_atacado
--       ADMIN NAO FURA estas 2 chaves (igual ao preco: ehPaginaSemBypassAdmin em useAuth + RPCs da task 2): todo tenant_admin/admin
--       existente com loja ganha ver+editar das 2 por linha explicita, para ninguem perder o fechamento no deploy. super_admin fura.
-- ============================== TRAVA / HORARIO ==============================
-- ADD COLUMN + ADD CONSTRAINT pegam ACCESS EXCLUSIVE em public.modelos (a tabela mais lida do app) ate o COMMIT. Os statements sao
-- catalogo-only (coluna sem DEFAULT; as 6 colunas nascem NULL, entao o CHECK passa em todas as linhas - ha uma varredura curta
-- de modelos sob a trava, ~455 linhas na copia). HORARIO CALMO. lock_timeout 500ms + ate 3 tentativas dentro do proprio arquivo
-- (1s entre elas): se nao pegar a trava, NADA muda (55P03 na 3a) - e so rodar de novo. NAO toca auth/storage/realtime (sem
-- CREATE POLICY/TRIGGER). O backfill pega so RowExclusive em user_permissions/papel_permissoes.
-- Idempotente: ADD COLUMN IF NOT EXISTS; CHECK/FK com guarda em pg_constraint; INSERTs com ON CONFLICT DO NOTHING (nao desfaz o que a
-- pessoa ajustou depois). Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- Volta: supabase/rollback/20261221100000_fechamento_colunas_permissoes_down.sql (DROP COLUMN = AccessExclusive de novo; recusa se ha
-- fechamento gravado sem a confirmacao do dono).
-- Nota de desenho: FK ON DELETE SET NULL + CHECK de par - apagar um usuario que fechou algo zera *_por e deixa *_em, o que o CHECK
-- recusa (23514, a exclusao do usuario falha). Hoje usuario so e apagado no excluir/reset de loja (session_replication_role=replica:
-- FK nao dispara, o card some junto). Se um dia houver "excluir usuario", reabra os fechamentos dele antes (ou afrouxe o CHECK).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '500ms';

DO $fechamento$
DECLARE
  i int;
  r record;
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      ALTER TABLE public.modelos
        ADD COLUMN IF NOT EXISTS custo_fechado_por uuid,
        ADD COLUMN IF NOT EXISTS custo_fechado_em timestamptz,
        ADD COLUMN IF NOT EXISTS preco_varejo_fechado_por uuid,
        ADD COLUMN IF NOT EXISTS preco_varejo_fechado_em timestamptz,
        ADD COLUMN IF NOT EXISTS preco_atacado_fechado_por uuid,
        ADD COLUMN IF NOT EXISTS preco_atacado_fechado_em timestamptz;

      FOR r IN SELECT * FROM (VALUES
          ('custo_fechado_por',          'modelos_custo_fechado_por_fkey',          'modelos_custo_fechado_par_chk',          'custo_fechado_em'),
          ('preco_varejo_fechado_por',   'modelos_preco_varejo_fechado_por_fkey',   'modelos_preco_varejo_fechado_par_chk',   'preco_varejo_fechado_em'),
          ('preco_atacado_fechado_por',  'modelos_preco_atacado_fechado_por_fkey',  'modelos_preco_atacado_fechado_par_chk',  'preco_atacado_fechado_em')
        ) AS t(col_por, fk, chk, col_em) LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.modelos'::regclass AND conname = r.fk) THEN
          EXECUTE format('ALTER TABLE public.modelos ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.users(id) ON DELETE SET NULL', r.fk, r.col_por);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.modelos'::regclass AND conname = r.chk) THEN
          EXECUTE format('ALTER TABLE public.modelos ADD CONSTRAINT %I CHECK ((%I IS NULL) = (%I IS NULL))', r.chk, r.col_por, r.col_em);
        END IF;
      END LOOP;
      EXIT; -- deu certo
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'fechamento: nao consegui a trava de public.modelos em 3 tentativas - nada mudou; rode de novo em horario calmo' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $fechamento$;

COMMENT ON COLUMN public.modelos.custo_fechado_por IS 'Fechamento do custo: quem fechou (NULL = custo aberto). Par com custo_fechado_em (CHECK). Fechado = IS NOT NULL.';
COMMENT ON COLUMN public.modelos.preco_varejo_fechado_por IS 'Fechamento do preco de varejo: quem fechou (NULL = aberto). Par com preco_varejo_fechado_em (CHECK).';
COMMENT ON COLUMN public.modelos.preco_atacado_fechado_por IS 'Fechamento do preco de atacado: quem fechou (NULL = aberto). Par com preco_atacado_fechado_em (CHECK).';

-- (2) BACKFILL das 2 permissoes novas. DO NOTHING: nao desfaz ajuste feito depois; reaplicar nao duplica.
-- fechar_custo <- EDITA custos (Planejamento OU Desenvolvimento)
INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar)
SELECT DISTINCT up.user_id, up.tenant_id, 'criacao_planejamento:fechar_custo', true, true
  FROM public.user_permissions up
 WHERE up.pagina IN ('criacao_planejamento:custos', 'criacao_desenvolvimento:custos') AND up.pode_editar = true
ON CONFLICT (user_id, pagina) DO NOTHING;

INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar)
SELECT DISTINCT pp.papel_id, pp.tenant_id, 'criacao_planejamento:fechar_custo', true, true
  FROM public.papel_permissoes pp
 WHERE pp.pagina IN ('criacao_planejamento:custos', 'criacao_desenvolvimento:custos') AND pp.pode_editar = true
ON CONFLICT (papel_id, pagina) DO NOTHING;

-- fechar_preco <- EDITA preco de varejo OU de atacado
INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar)
SELECT DISTINCT up.user_id, up.tenant_id, 'criacao_planejamento:fechar_preco', true, true
  FROM public.user_permissions up
 WHERE up.pagina IN ('criacao_planejamento:preco_venda', 'criacao_planejamento:preco_atacado') AND up.pode_editar = true
ON CONFLICT (user_id, pagina) DO NOTHING;

INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar)
SELECT DISTINCT pp.papel_id, pp.tenant_id, 'criacao_planejamento:fechar_preco', true, true
  FROM public.papel_permissoes pp
 WHERE pp.pagina IN ('criacao_planejamento:preco_venda', 'criacao_planejamento:preco_atacado') AND pp.pode_editar = true
ON CONFLICT (papel_id, pagina) DO NOTHING;

-- ADMINS (nao furam as 2 chaves): todo tenant_admin / admin existente com loja ganha ver+editar por linha explicita.
INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar)
SELECT DISTINCT u.id, u.tenant_id, k.pagina, true, true
  FROM public.user_roles ur
  JOIN public.users u ON u.id = ur.user_id
 CROSS JOIN (VALUES ('criacao_planejamento:fechar_custo'), ('criacao_planejamento:fechar_preco')) AS k(pagina)
 WHERE ur.role IN ('tenant_admin', 'admin') AND u.tenant_id IS NOT NULL
ON CONFLICT (user_id, pagina) DO NOTHING;

-- Pos-condicao: 6 colunas, 3 FKs SET NULL, 3 CHECKs
DO $pos$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name LIKE '%\_fechado\_%';
  IF n <> 6 THEN RAISE EXCEPTION 'fechamento: pos-condicao falhou (% colunas, esperado 6)', n USING ERRCODE = 'P0001'; END IF;
  SELECT count(*) INTO n FROM pg_constraint
   WHERE conrelid = 'public.modelos'::regclass AND contype = 'f' AND confdeltype = 'n'
     AND conname IN ('modelos_custo_fechado_por_fkey', 'modelos_preco_varejo_fechado_por_fkey', 'modelos_preco_atacado_fechado_por_fkey');
  IF n <> 3 THEN RAISE EXCEPTION 'fechamento: pos-condicao falhou (% FKs SET NULL, esperado 3)', n USING ERRCODE = 'P0001'; END IF;
  SELECT count(*) INTO n FROM pg_constraint
   WHERE conrelid = 'public.modelos'::regclass AND contype = 'c'
     AND conname IN ('modelos_custo_fechado_par_chk', 'modelos_preco_varejo_fechado_par_chk', 'modelos_preco_atacado_fechado_par_chk');
  IF n <> 3 THEN RAISE EXCEPTION 'fechamento: pos-condicao falhou (% CHECKs, esperado 3)', n USING ERRCODE = 'P0001'; END IF;
END $pos$;
COMMIT;
