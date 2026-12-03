-- Fechamento de custo e de preco (melhorias do Planejamento, 03/dez/2026; spec docs/superpowers/specs/2026-12-03-fechamento-custo-preco-design.md).
-- Task 1 (banco): so DADOS e PERMISSOES; as RPCs de fechar/reabrir e a trava vem nas tasks seguintes.
--   (1) 6 colunas NULLABLE em public.modelos: custo_fechado_{por_nome,em}, preco_varejo_fechado_{por_nome,em}, preco_atacado_fechado_{por_nome,em}.
--       O fechador e guardado como NOME EM TEXTO, SEM FK (padrao audit_log): excluir/renomear usuario nunca mexe no card.
--       "Fechado" = *_fechado_em IS NOT NULL (a data e a verdade; o nome e informativo).
--       3 CHECKs de par: (em IS NULL) = (por_nome IS NULL) - nunca um sem o outro (seguro: nada externo zera o nome).
--   (2) Backfill das 2 chaves novas de permissao em user_permissions e papel_permissoes (ver+editar), ON CONFLICT DO NOTHING:
--         criacao_planejamento:fechar_custo <- quem EDITA criacao_planejamento:custos OU criacao_desenvolvimento:custos
--         criacao_planejamento:fechar_preco <- quem EDITA criacao_planejamento:preco_venda OU :preco_atacado
--       Over-grant marginal ACEITO (decisao do dono): o backfill por PAPEL (papel_permissoes) concede a chave a todo usuario que usa o papel,
--       mesmo que ele tenha uma excecao individual negativa na chave de origem (custos/preco) - o admin da loja ajusta pelo editor de permissoes.
--       ADMIN NAO FURA estas 2 chaves (igual ao preco: ehPaginaSemBypassAdmin em useAuth + RPCs da task 2): todo tenant_admin/admin
--       existente com loja ganha ver+editar das 2 por linha explicita, para ninguem perder o fechamento no deploy. super_admin fura.
--   (3) DELEGACAO ("nao da o que nao tem"): _exige_delegacao_preco (20261211100000; chamada por set_user_permissions/salvar_papel) passa a
--       cobrir tambem fechar_custo/fechar_preco: so quem tem EDITAR a chave (ou super admin) concede/retira ver/editar dela - 42501
--       'preco_sem_delegacao: <chave>'. CREATE OR REPLACE com guarda de md5 (antes 409b4cf8..., depois no pos-condicao). Reaplicar a
--       20261211100000 DEPOIS desta devolveria a guarda de 2 chaves: rode o _down desta antes.
-- ============================== TRAVA / HORARIO ==============================
-- ADD COLUMN + ADD CONSTRAINT pegam ACCESS EXCLUSIVE em public.modelos (a tabela mais lida do app) ate o COMMIT. Os statements sao
-- catalogo-only (coluna sem DEFAULT; as 6 colunas nascem NULL, entao o CHECK passa em todas as linhas - ha uma varredura curta
-- de modelos sob a trava, ~455 linhas na copia). HORARIO CALMO. lock_timeout 500ms + ate 3 tentativas dentro do proprio arquivo
-- (1s entre elas): se nao pegar a trava, NADA muda (55P03 na 3a) - e so rodar de novo. NAO toca auth/storage/realtime (sem
-- CREATE POLICY/TRIGGER; sem FK nova, entao nem ShareRowExclusive em users). O backfill pega so RowExclusive em user_permissions/papel_permissoes.
-- Idempotente: ADD COLUMN IF NOT EXISTS; CHECK com guarda em pg_constraint; INSERTs com ON CONFLICT DO NOTHING (nao desfaz o que a
-- pessoa ajustou depois). Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- Volta: supabase/rollback/20261221100000_fechamento_colunas_permissoes_down.sql (DROP COLUMN = AccessExclusive de novo; recusa se ha
-- fechamento gravado sem a confirmacao do dono; devolve o texto de antes de _exige_delegacao_preco).
-- Por que o NOME em texto e SEM FK: usuario PODE ser excluido individualmente (src/lib/tenant-admin.functions.ts e src/lib/admin.functions.ts
-- fazem DELETE em public.users, sem session_replication_role=replica). Com FK ON DELETE SET NULL + CHECK de par, apagar quem fechou um card
-- zeraria so o *_por e o CHECK recusaria (23514), travando a exclusao do usuario. Guardando o nome, o fechamento sobrevive ao usuario.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '500ms';

-- Pre-condicao: _exige_delegacao_preco existe e esta no texto da 20261211100000 (antes) ou ja no desta frente (idempotencia).
DO $guarda$
DECLARE v text;
BEGIN
  IF to_regprocedure('public._exige_delegacao_preco(jsonb,jsonb)') IS NULL OR to_regprocedure('public._pode_editar_preco(text)') IS NULL THEN
    RAISE EXCEPTION 'fechamento: _exige_delegacao_preco/_pode_editar_preco ausentes - aplique 20261211100000 antes' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef('public._exige_delegacao_preco(jsonb,jsonb)'::regprocedure));
  IF v NOT IN ('409b4cf8b14718504215e13e1c0d1e28', 'fd8ea531be3a4a7d18ac8323885f3c66') THEN
    RAISE EXCEPTION 'fechamento: _exige_delegacao_preco com texto inesperado (md5 %) - outra frente mexeu; gere de novo', v USING ERRCODE = 'P0001';
  END IF;
END $guarda$;

DO $fechamento$
DECLARE
  i int;
  r record;
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      ALTER TABLE public.modelos
        ADD COLUMN IF NOT EXISTS custo_fechado_por_nome text,
        ADD COLUMN IF NOT EXISTS custo_fechado_em timestamptz,
        ADD COLUMN IF NOT EXISTS preco_varejo_fechado_por_nome text,
        ADD COLUMN IF NOT EXISTS preco_varejo_fechado_em timestamptz,
        ADD COLUMN IF NOT EXISTS preco_atacado_fechado_por_nome text,
        ADD COLUMN IF NOT EXISTS preco_atacado_fechado_em timestamptz;

      FOR r IN SELECT * FROM (VALUES
          ('custo_fechado_por_nome',          'modelos_custo_fechado_par_chk',          'custo_fechado_em'),
          ('preco_varejo_fechado_por_nome',   'modelos_preco_varejo_fechado_par_chk',   'preco_varejo_fechado_em'),
          ('preco_atacado_fechado_por_nome',  'modelos_preco_atacado_fechado_par_chk',  'preco_atacado_fechado_em')
        ) AS t(col_nome, chk, col_em) LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.modelos'::regclass AND conname = r.chk) THEN
          EXECUTE format('ALTER TABLE public.modelos ADD CONSTRAINT %I CHECK ((%I IS NULL) = (%I IS NULL))', r.chk, r.col_em, r.col_nome);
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

COMMENT ON COLUMN public.modelos.custo_fechado_em IS 'Fechamento do custo: quando fechou (NULL = custo aberto). FECHADO = IS NOT NULL. Par com custo_fechado_por_nome (CHECK).';
COMMENT ON COLUMN public.modelos.custo_fechado_por_nome IS 'Nome (texto, sem FK) de quem fechou o custo - informativo; sobrevive a exclusao do usuario.';
COMMENT ON COLUMN public.modelos.preco_varejo_fechado_em IS 'Fechamento do preco de varejo: quando fechou (NULL = aberto). FECHADO = IS NOT NULL. Par com preco_varejo_fechado_por_nome (CHECK).';
COMMENT ON COLUMN public.modelos.preco_varejo_fechado_por_nome IS 'Nome (texto, sem FK) de quem fechou o preco de varejo - informativo.';
COMMENT ON COLUMN public.modelos.preco_atacado_fechado_em IS 'Fechamento do preco de atacado: quando fechou (NULL = aberto). FECHADO = IS NOT NULL. Par com preco_atacado_fechado_por_nome (CHECK).';
COMMENT ON COLUMN public.modelos.preco_atacado_fechado_por_nome IS 'Nome (texto, sem FK) de quem fechou o preco de atacado - informativo.';

-- (3) DELEGACAO: _exige_delegacao_preco cobre tambem fechar_custo/fechar_preco (mesma logica; so a lista de chaves cresce).
CREATE OR REPLACE FUNCTION public._exige_delegacao_preco(_atual jsonb, _novo jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k text;
  v_ver_atual boolean; v_edt_atual boolean; v_ver_novo boolean; v_edt_novo boolean;
BEGIN
  IF public.is_super_admin() THEN RETURN; END IF;
  FOREACH k IN ARRAY ARRAY['criacao_planejamento:preco_venda', 'criacao_planejamento:preco_atacado', 'criacao_planejamento:fechar_custo', 'criacao_planejamento:fechar_preco'] LOOP
    SELECT coalesce(bool_or(coalesce((a->>'pode_ver')::boolean, false)), false),
           coalesce(bool_or(coalesce((a->>'pode_editar')::boolean, false)), false)
      INTO v_ver_atual, v_edt_atual
      FROM jsonb_array_elements(coalesce(_atual, '[]'::jsonb)) a WHERE a->>'pagina' = k;
    SELECT coalesce(bool_or(coalesce((a->>'pode_ver')::boolean, false)), false),
           coalesce(bool_or(coalesce((a->>'pode_editar')::boolean, false)), false)
      INTO v_ver_novo, v_edt_novo
      FROM jsonb_array_elements(coalesce(_novo, '[]'::jsonb)) a WHERE a->>'pagina' = k;
    IF (v_ver_novo IS DISTINCT FROM v_ver_atual OR v_edt_novo IS DISTINCT FROM v_edt_atual)
       AND NOT public._pode_editar_preco(k) THEN
      RAISE EXCEPTION 'preco_sem_delegacao: %', k USING ERRCODE = '42501';
    END IF;
  END LOOP;
END
$function$;
REVOKE EXECUTE ON FUNCTION public._exige_delegacao_preco(jsonb, jsonb) FROM PUBLIC, anon, authenticated;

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

-- Pos-condicao: 3 colunas text + 3 timestamptz, sem FK nas colunas de fechamento, 3 CHECKs, guarda de delegacao no texto desta frente
DO $pos$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'modelos'
     AND ((column_name IN ('custo_fechado_por_nome', 'preco_varejo_fechado_por_nome', 'preco_atacado_fechado_por_nome') AND data_type = 'text')
       OR (column_name IN ('custo_fechado_em', 'preco_varejo_fechado_em', 'preco_atacado_fechado_em') AND data_type = 'timestamp with time zone'));
  IF n <> 6 THEN RAISE EXCEPTION 'fechamento: pos-condicao falhou (% colunas certas, esperado 6)', n USING ERRCODE = 'P0001'; END IF;
  SELECT count(*) INTO n FROM pg_constraint
   WHERE conrelid = 'public.modelos'::regclass AND contype = 'f'
     AND conkey && ARRAY(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.modelos'::regclass AND attname LIKE '%\_fechado\_%');
  IF n <> 0 THEN RAISE EXCEPTION 'fechamento: pos-condicao falhou (% FK nas colunas de fechamento, esperado 0)', n USING ERRCODE = 'P0001'; END IF;
  SELECT count(*) INTO n FROM pg_constraint
   WHERE conrelid = 'public.modelos'::regclass AND contype = 'c'
     AND conname IN ('modelos_custo_fechado_par_chk', 'modelos_preco_varejo_fechado_par_chk', 'modelos_preco_atacado_fechado_par_chk');
  IF n <> 3 THEN RAISE EXCEPTION 'fechamento: pos-condicao falhou (% CHECKs, esperado 3)', n USING ERRCODE = 'P0001'; END IF;
  IF md5(pg_get_functiondef('public._exige_delegacao_preco(jsonb,jsonb)'::regprocedure)) IS DISTINCT FROM 'fd8ea531be3a4a7d18ac8323885f3c66' THEN
    RAISE EXCEPTION 'fechamento: pos-condicao falhou (_exige_delegacao_preco fora do texto desta frente)' USING ERRCODE = 'P0001';
  END IF;
END $pos$;
COMMIT;
