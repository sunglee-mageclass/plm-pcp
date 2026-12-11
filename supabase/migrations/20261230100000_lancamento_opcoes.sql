-- Lancamento configuravel em Cadastro > Atributos (Task 1, BANCO). Desenho: docs/superpowers/specs/2026-12-11-lancamentos-atributo-design.md
-- GERADO por .superpowers/sdd/2026-12-11-lancamentos-atributo/mig/gen.py (troca de texto EXATA sobre o vivo; nunca editar a mao).
-- O campo "Lancamento" (modelos/produtos_acabados/produtos_importados.semana e as semanas do OTB) guarda o NUMERO ('1'..'5'). Cada loja passa a
-- ter a lista de opcoes configuravel: numero interno FIXO + nome EDITAVEL. Os registros continuam guardando o NUMERO (renomear muda so a
-- exibicao); adicionar = proximo numero da loja (max+1); remover = so se ninguem usa (RECUSA com a contagem). A tabela `lancamentos` antiga
-- esta APOSENTADA: nada aqui a toca nem usa esse nome.
--
-- O QUE MUDA:
--   1) TABELA public.lancamento_opcoes (id, tenant_id, numero int > 0, nome text nao vazio, created_at, updated_at); UNIQUE (tenant_id, numero) e
--      indice unico (tenant_id, lower(btrim(nome))) = sem nome repetido na loja (sem diferenciar maiuscula nem espaco nas pontas). RLS: SELECT
--      da propria loja (padrao lojas_direcionamento). ESCRITA SO PELAS RPCs: authenticated so tem SELECT (sem INSERT/UPDATE/DELETE/TRUNCATE),
--      anon nada. Auditoria: fn_audit (AFTER INSERT/UPDATE/DELETE), como lojas_direcionamento.
--   2) SEED das lojas EXISTENTES: 1..5 (nomes "1".."5") para toda loja SEM linha + todo numero inteiro positivo ja em uso nas 8 fontes
--      (nome = o proprio numero). Fontes: modelos.semana, produtos_acabados.semana, produtos_importados.semana, colecao_semanas.semana,
--      colecao_semana_categorias.semana, colecao_subcolecoes.semanas (int[]), colecao_subcolecoes.datas_semanas (chaves jsonb),
--      colecao_pv_itens.qtd_semanas (chaves jsonb). Vazio/NULL nao conta como uso. VALOR EM USO QUE NAO E INTEIRO POSITIVO (regex
--      ^[1-9][0-9]{0,8}$, sem espaco nem zero a esquerda) = a migration RECUSA inteira (P0001 lancamento_valor_invalido, nada muda): o Passo 0
--      do kit lista esses casos ANTES (corrigir o dado e rodar de novo).
--   3) _seed_tenant_defaults: troca de texto EXATA (ancora unica, +1 INSERT 1..5 no fim) -> loja nova e reset_loja nascem com 1..5.
--      _wipe_tenant_core NAO muda: o loop dele apaga TODA tabela com coluna tenant_id (a guarda abaixo confere que o loop segue la) e
--      o seed recria; provado em tests/integration/lancamento-opcoes.test.ts.
--   4) RPCs (SECURITY DEFINER, search_path=public; login + loja ativa; so authenticated/service_role):
--        lancamento_opcao_salvar(_id uuid, _nome text) -> jsonb {id,numero,nome}: _id NULL cria com numero = max+1 sob advisory lock por loja;
--          senao renomeia. Edicao exige EDITAR cadastro_atributos OU a secao cadastro_atributos:lancamentos (_seg_exige_pagina, OU entre
--          as duas; a recusa e 42501 'sem_permissao_pagina: cadastro_atributos|cadastro_atributos:lancamentos').
--        lancamento_opcao_excluir(_id uuid) -> void: recusa P0001 'lancamento_em_uso: N' se o numero aparece em QUALQUER das 8 fontes da MESMA loja.
--        lancamento_opcoes_uso() -> table(numero int, qtd bigint): usos por numero (so numero com qtd > 0), para a tela. Leitura: login + loja.
--      Erros P0001 ASCII: lancamento_nome_vazio, lancamento_nome_repetido, lancamento_em_uso: N, lancamento_nao_encontrado (id de outra loja
--      ou inexistente = o MESMO erro, sem oraculo). Nome gravado SEM espacos/tab/quebra nas pontas.
--      Auxiliares com tenant por PARAMETRO (EXECUTE revogado de PUBLIC/anon/authenticated, inv. 9): _lancamento_valores_core(uuid) e
--      _lancamento_uso_core(uuid) (mesma contagem para o excluir e para o uso).
--
-- DEPLOY: banco ANTES do site (site novo + banco velho = card de atributos e listas sem dados -> caem no padrao 1..5; site velho + banco novo
-- = inofensivo). Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS (medidas na copia por diferenca de pg_locks): CREATE TABLE ... REFERENCES tenants = ShareRowExclusive em `tenants` ate o COMMIT (leitura
-- passa; escrita em tenants espera) e CREATE POLICY dispara o hook supautils (policy_grants) = AccessExclusive nas ~23 tabelas de auth/storage/
-- realtime ATE O COMMIT (login/upload/Realtime esperam): por isso a policy e o ULTIMO comando antes do COMMIT (janela de ms). HORARIO CALMO;
-- lock_timeout 1500ms: 55P03 ou 40P01 = nada mudou, rodar o arquivo de novo.
-- Idempotente (CREATE ... IF NOT EXISTS / OR REPLACE; seed so para loja sem linha; ON CONFLICT DO NOTHING).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._seed_tenant_defaults(uuid)
--     ANTES  68fa8c350f62838d7c367d0cfae89997
--     DEPOIS eb4068c29d4bbf3712526cbb8491019c
-- ====================================================================================
-- LIFO: enquanto esta migration estiver viva, RECUSAM pela guarda md5 os inversos que fixam o texto de _seed_tenant_defaults (p.ex.
-- 20261007100000_integracao_1_tabelas_down.sql): desfazer ESTA antes (20261230100000_down.sql devolve o ANTES).
-- Volta: supabase/rollback/20261230100000_lancamento_opcoes_down.sql (NEUTRO: seed de volta ao ANTES, as 3 RPCs recusam/no-op; a tabela FICA) e,
-- opcional e DEPOIS, 20261230100000_lancamento_opcoes_down_drop.sql (DROP das funcoes; a tabela so cai com SET LOCAL app.confirmo_apagar_lancamento_opcoes = 'sim').
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias, as 8 fontes, loop generico do wipe e md5 do _seed_tenant_defaults (ANTES ou DEPOIS)
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  IF to_regclass('public.tenants') IS NULL
     OR to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public.fn_audit()') IS NULL
     OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regprocedure('public.user_can_edit(text)') IS NULL
     OR to_regprocedure('public._wipe_tenant_core(uuid,boolean)') IS NULL
     OR to_regprocedure('public.reset_loja(uuid)') IS NULL THEN
    RAISE EXCEPTION 'lancamento_opcoes_dep: objeto de base ausente (tenants/get_user_tenant_id/fn_audit/_seg_exige_pagina/user_can_edit/_wipe_tenant_core/reset_loja)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('modelos', 'semana'),
      ('produtos_acabados', 'semana'),
      ('produtos_importados', 'semana'),
      ('colecao_semanas', 'semana'),
      ('colecao_semana_categorias', 'semana'),
      ('colecao_subcolecoes', 'semanas'),
      ('colecao_subcolecoes', 'datas_semanas'),
      ('colecao_pv_itens', 'qtd_semanas')
    ) AS f(tbl, col)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns c
                    WHERE c.table_schema = 'public' AND c.table_name = r.tbl AND c.column_name = r.col)
       OR NOT EXISTS (SELECT 1 FROM information_schema.columns c
                       WHERE c.table_schema = 'public' AND c.table_name = r.tbl AND c.column_name = 'tenant_id') THEN
      RAISE EXCEPTION 'lancamento_opcoes_dep: fonte %.% (ou a coluna tenant_id dela) ausente', r.tbl, r.col USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- reset_loja/excluir_loja apagam a tabela nova pelo loop generico de _wipe_tenant_core (toda tabela com tenant_id): ele tem de seguir la
  v := pg_get_functiondef(to_regprocedure('public._wipe_tenant_core(uuid,boolean)'));
  IF position('information_schema.columns' IN v) = 0 OR position('column_name = ''tenant_id''' IN v) = 0 OR position('DELETE FROM public.%I WHERE tenant_id = $1' IN v) = 0 THEN
    RAISE EXCEPTION 'lancamento_opcoes_dep: _wipe_tenant_core nao tem mais o loop generico por tenant_id - o reset_loja nao apagaria lancamento_opcoes' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._seed_tenant_defaults(uuid)')));
  IF v IS NULL OR v NOT IN ('68fa8c350f62838d7c367d0cfae89997', 'eb4068c29d4bbf3712526cbb8491019c') THEN
    RAISE EXCEPTION 'lancamento_opcoes_dep: _seed_tenant_defaults com texto inesperado (md5 %) - outra frente mexeu; gere de novo', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) AUXILIARES (tenant por parametro -> EXECUTE revogado dos TRES): os valores das 8 fontes e o uso por numero
-- ======================================================================================================================================
-- Valores NAO vazios (nullif(btrim,'')) das 8 fontes da loja, crus (texto), 1 linha por ocorrencia: escalar = 1 por linha da tabela;
-- semanas int[] = 1 por (linha, elemento distinto); jsonb = 1 por chave (so objeto).
CREATE OR REPLACE FUNCTION public._lancamento_valores_core(_tid uuid)
 RETURNS TABLE(fonte text, valor text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT f.fonte, f.valor
    FROM (
      SELECT 'modelos.semana'::text AS fonte, m.semana::text AS valor FROM public.modelos m WHERE m.tenant_id = _tid
      UNION ALL
      SELECT 'produtos_acabados.semana', p.semana::text FROM public.produtos_acabados p WHERE p.tenant_id = _tid
      UNION ALL
      SELECT 'produtos_importados.semana', p.semana::text FROM public.produtos_importados p WHERE p.tenant_id = _tid
      UNION ALL
      SELECT 'colecao_semanas.semana', s.semana::text FROM public.colecao_semanas s WHERE s.tenant_id = _tid
      UNION ALL
      SELECT 'colecao_semana_categorias.semana', s.semana::text FROM public.colecao_semana_categorias s WHERE s.tenant_id = _tid
      UNION ALL
      SELECT 'colecao_subcolecoes.semanas', d.e
        FROM (SELECT DISTINCT c.id, e::text AS e
                FROM public.colecao_subcolecoes c CROSS JOIN LATERAL unnest(c.semanas) AS e
               WHERE c.tenant_id = _tid) d
      UNION ALL
      SELECT 'colecao_subcolecoes.datas_semanas', k
        FROM public.colecao_subcolecoes c
        CROSS JOIN LATERAL jsonb_object_keys(CASE WHEN jsonb_typeof(c.datas_semanas) = 'object' THEN c.datas_semanas ELSE '{}'::jsonb END) AS k
       WHERE c.tenant_id = _tid
      UNION ALL
      SELECT 'colecao_pv_itens.qtd_semanas', k
        FROM public.colecao_pv_itens i
        CROSS JOIN LATERAL jsonb_object_keys(CASE WHEN jsonb_typeof(i.qtd_semanas) = 'object' THEN i.qtd_semanas ELSE '{}'::jsonb END) AS k
       WHERE i.tenant_id = _tid
    ) f
   WHERE nullif(btrim(f.valor), '') IS NOT NULL
$function$;

-- Uso por numero: so valores que sao inteiro positivo (regex estrito; o CASE garante que o cast so roda no que casa).
CREATE OR REPLACE FUNCTION public._lancamento_uso_core(_tid uuid)
 RETURNS TABLE(numero integer, qtd bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT u.n, count(*)::bigint
    FROM (SELECT CASE WHEN v.valor ~ '^[1-9][0-9]{0,8}$' THEN v.valor::integer END AS n
            FROM public._lancamento_valores_core(_tid) v) u
   WHERE u.n IS NOT NULL
   GROUP BY u.n
   ORDER BY u.n
$function$;

REVOKE EXECUTE ON FUNCTION public._lancamento_valores_core(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._lancamento_uso_core(uuid) FROM PUBLIC, anon, authenticated;

-- ======================================================================================================================================
-- 2) PRE-SCAN: valor em uso que NAO e inteiro positivo = RECUSA (nada foi criado ainda alem das 2 auxiliares, desfeitas junto)
-- ======================================================================================================================================
DO $prescan$
DECLARE
  v_n bigint;
  v_amostra text;
BEGIN
  SELECT count(*) INTO v_n
    FROM public.tenants t CROSS JOIN LATERAL public._lancamento_valores_core(t.id) v
   WHERE v.valor !~ '^[1-9][0-9]{0,8}$';
  IF v_n > 0 THEN
    SELECT string_agg(a.fonte || '=' || a.valor, ', ' ORDER BY a.fonte, a.valor) INTO v_amostra
      FROM (SELECT DISTINCT v.fonte, regexp_replace(left(v.valor, 24), '[^ -~]', '?', 'g') AS valor
              FROM public.tenants t CROSS JOIN LATERAL public._lancamento_valores_core(t.id) v
             WHERE v.valor !~ '^[1-9][0-9]{0,8}$'
             ORDER BY 1, 2 LIMIT 8) a;
    RAISE EXCEPTION 'lancamento_valor_invalido: % valor(es) de Lancamento em uso nao sao numero inteiro positivo (ex.: %) - corrija o dado (Passo 0 do kit) e rode de novo', v_n, v_amostra
      USING ERRCODE = 'P0001';
  END IF;
END
$prescan$;

-- ======================================================================================================================================
-- 3) TABELA + indices + privilegios (RLS e policy no FIM do arquivo: ver TRAVAS no cabecalho)
-- ======================================================================================================================================
CREATE TABLE IF NOT EXISTS public.lancamento_opcoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  numero integer NOT NULL CHECK (numero > 0),
  nome text NOT NULL CHECK (btrim(nome) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lancamento_opcoes_tenant_numero_uk UNIQUE (tenant_id, numero)
);
CREATE UNIQUE INDEX IF NOT EXISTS lancamento_opcoes_tenant_nome_uk ON public.lancamento_opcoes (tenant_id, lower(btrim(nome)));

ALTER TABLE public.lancamento_opcoes ENABLE ROW LEVEL SECURITY;

-- escrita SO pelas RPCs (DEFINER): o cliente so le. A tabela nasce arwd para authenticated (default ACL): tira tudo e devolve so o SELECT.
REVOKE ALL ON TABLE public.lancamento_opcoes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.lancamento_opcoes TO authenticated;

-- ======================================================================================================================================
-- 4) SEED das lojas existentes (ANTES do gatilho de auditoria: nao enche o audit_log com o seed)
-- ======================================================================================================================================
INSERT INTO public.lancamento_opcoes (tenant_id, numero, nome)
SELECT t.id, g.n, g.n::text
  FROM public.tenants t CROSS JOIN generate_series(1, 5) AS g(n)
 WHERE NOT EXISTS (SELECT 1 FROM public.lancamento_opcoes o WHERE o.tenant_id = t.id)
ON CONFLICT DO NOTHING;

INSERT INTO public.lancamento_opcoes (tenant_id, numero, nome)
SELECT t.id, u.numero, u.numero::text
  FROM public.tenants t CROSS JOIN LATERAL public._lancamento_uso_core(t.id) u
ON CONFLICT DO NOTHING;

DROP TRIGGER IF EXISTS audit_lancamento_opcoes ON public.lancamento_opcoes;
CREATE TRIGGER audit_lancamento_opcoes AFTER INSERT OR DELETE OR UPDATE ON public.lancamento_opcoes
  FOR EACH ROW EXECUTE FUNCTION public.fn_audit();

-- ======================================================================================================================================
-- 5) _seed_tenant_defaults: loja nova e reset_loja nascem com 1..5 (troca EXATA do texto vivo; ancora unica)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._seed_tenant_defaults(_tid uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.tenant_config (tenant_id) VALUES (_tid)
  ON CONFLICT (tenant_id) DO NOTHING;

  INSERT INTO public.categorias_terceirizado (tenant_id, nome, ordem) VALUES
    (_tid, 'Corte', 0), (_tid, 'Oficina', 1), (_tid, 'PL', 2)
  ON CONFLICT (tenant_id, nome) DO NOTHING;

  -- 12 meses FIXOS (ordem 1..12) — a UI não deixa criar (atributo `fixed`), então precisam
  -- existir sempre; senão o dropdown de Mês (Planejamento/CAD/CQ/OTB/Lançamentos) fica vazio.
  INSERT INTO public.meses (tenant_id, mes, ordem) VALUES
    (_tid, 'Janeiro', 1), (_tid, 'Fevereiro', 2), (_tid, 'Março', 3),
    (_tid, 'Abril', 4), (_tid, 'Maio', 5), (_tid, 'Junho', 6),
    (_tid, 'Julho', 7), (_tid, 'Agosto', 8), (_tid, 'Setembro', 9),
    (_tid, 'Outubro', 10), (_tid, 'Novembro', 11), (_tid, 'Dezembro', 12)
  ON CONFLICT (tenant_id, mes) DO NOTHING;

  -- Ano corrente + próximo, p/ a loja já posicionar modelos no calendário ao abrir/resetar.
  INSERT INTO public.anos (tenant_id, ano) VALUES
    (_tid, EXTRACT(YEAR FROM CURRENT_DATE)::int::text),
    (_tid, (EXTRACT(YEAR FROM CURRENT_DATE)::int + 1)::text)
  ON CONFLICT (tenant_id, ano) DO NOTHING;

  -- Lojas do Direcionamento: E-commerce (padrão) + Loja Física — renomeáveis depois.
  INSERT INTO public.lojas_direcionamento (tenant_id, nome, ativo, is_default, ordem) VALUES
    (_tid, 'E-commerce', true, true, 1),
    (_tid, 'Loja Física', true, false, 2)
  ON CONFLICT (tenant_id, nome) DO NOTHING;

  -- Categorias de fornecedor fixas (Aviamento/Insumo/Produto Acabado/Tecido/Produto Importado).
  INSERT INTO public.categorias_fornecedor (tenant_id, nome, fixa) VALUES
    (_tid, 'Aviamento', true),
    (_tid, 'Insumo', true),
    (_tid, 'Produto Acabado', true),
    (_tid, 'Tecido', true),
    (_tid, 'Produto Importado', true)
  ON CONFLICT (tenant_id, nome) DO NOTHING;

  -- 7º BLOCO (D2): tipos de insumo iniciais — Cartão/Croqui/Etiqueta (protegido: não excluíveis).
  INSERT INTO public.tipos_insumo (tenant_id, nome, protegido) VALUES
    (_tid, 'Cartão', true),
    (_tid, 'Croqui', true),
    (_tid, 'Etiqueta', true)
  ON CONFLICT (tenant_id, nome) DO NOTHING;

  -- [integracao v1] Integração + API (set/2026): a config nasce com o padrão (campos do layout #1-#17 marcados, Foto
  -- desmarcada — P-83 A). reset_loja e a criação de loja passam por aqui (N9/n6).
  INSERT INTO public.integracao_config (tenant_id) VALUES (_tid)
  ON CONFLICT (tenant_id) DO NOTHING;

  -- [lancamento] Lancamento configuravel (Cadastro > Atributos): toda loja nasce com as opcoes 1..5 (nomes "1".."5";
  -- numero interno fixo + nome editavel). reset_loja (apaga a tabela no loop de tenant_id) e a criacao de loja passam por aqui.
  INSERT INTO public.lancamento_opcoes (tenant_id, numero, nome)
  SELECT _tid, g.n, g.n::text FROM generate_series(1, 5) AS g(n)
  ON CONFLICT DO NOTHING;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public._seed_tenant_defaults(uuid) FROM PUBLIC, anon, authenticated;

-- ======================================================================================================================================
-- 6) RPCs
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.lancamento_opcao_salvar(_id uuid, _nome text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_nome text;
  v_row public.lancamento_opcoes%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'lancamento_nao_autenticado' USING ERRCODE = '42501';
  END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant IS NULL OR v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'lancamento_sem_loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('cadastro_atributos', 'cadastro_atributos:lancamentos');
  -- sem espaco/tab/quebra nas pontas (o CHECK e o indice unico usam btrim, que so tira espaco)
  v_nome := btrim(regexp_replace(coalesce(_nome, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'));
  IF v_nome = '' THEN
    RAISE EXCEPTION 'lancamento_nome_vazio' USING ERRCODE = 'P0001';
  END IF;
  -- 1 escritor por vez por loja: numero = max+1 sem corrida e nome repetido vira erro nosso (nunca 23505 cru)
  PERFORM pg_advisory_xact_lock(hashtext('lancamento_opcoes:' || v_tenant::text));
  IF _id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.lancamento_opcoes o WHERE o.tenant_id = v_tenant AND lower(btrim(o.nome)) = lower(v_nome)) THEN
      RAISE EXCEPTION 'lancamento_nome_repetido' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.lancamento_opcoes (tenant_id, numero, nome)
    VALUES (v_tenant,
            (SELECT coalesce(max(o.numero), 0) + 1 FROM public.lancamento_opcoes o WHERE o.tenant_id = v_tenant),
            v_nome)
    RETURNING * INTO v_row;
  ELSE
    SELECT * INTO v_row FROM public.lancamento_opcoes o WHERE o.id = _id AND o.tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'lancamento_nao_encontrado' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.lancamento_opcoes o WHERE o.tenant_id = v_tenant AND o.id <> _id AND lower(btrim(o.nome)) = lower(v_nome)) THEN
      RAISE EXCEPTION 'lancamento_nome_repetido' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.lancamento_opcoes SET nome = v_nome, updated_at = now() WHERE id = _id RETURNING * INTO v_row;
  END IF;
  RETURN jsonb_build_object('id', v_row.id, 'numero', v_row.numero, 'nome', v_row.nome);
END;
$function$;

CREATE OR REPLACE FUNCTION public.lancamento_opcao_excluir(_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_row public.lancamento_opcoes%ROWTYPE;
  v_qtd bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'lancamento_nao_autenticado' USING ERRCODE = '42501';
  END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant IS NULL OR v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'lancamento_sem_loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('cadastro_atributos', 'cadastro_atributos:lancamentos');
  PERFORM pg_advisory_xact_lock(hashtext('lancamento_opcoes:' || v_tenant::text));
  SELECT * INTO v_row FROM public.lancamento_opcoes o WHERE o.id = _id AND o.tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'lancamento_nao_encontrado' USING ERRCODE = 'P0001';
  END IF;
  SELECT coalesce(sum(u.qtd), 0) INTO v_qtd FROM public._lancamento_uso_core(v_tenant) u WHERE u.numero = v_row.numero;
  IF v_qtd > 0 THEN
    RAISE EXCEPTION 'lancamento_em_uso: %', v_qtd USING ERRCODE = 'P0001';
  END IF;
  DELETE FROM public.lancamento_opcoes WHERE id = _id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.lancamento_opcoes_uso()
 RETURNS TABLE(numero integer, qtd bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'lancamento_nao_autenticado' USING ERRCODE = '42501';
  END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant IS NULL OR v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'lancamento_sem_loja' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT u.numero, u.qtd FROM public._lancamento_uso_core(v_tenant) u ORDER BY u.numero;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.lancamento_opcao_salvar(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lancamento_opcao_salvar(uuid, text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.lancamento_opcao_excluir(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lancamento_opcao_excluir(uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.lancamento_opcoes_uso() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lancamento_opcoes_uso() TO authenticated, service_role;

-- ======================================================================================================================================
-- 7) POS-CONDICOES (tudo menos a policy)
-- ======================================================================================================================================
DO $pos$
DECLARE
  v_o oid;
  v_n bigint;
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._seed_tenant_defaults(uuid)'))) IS DISTINCT FROM 'eb4068c29d4bbf3712526cbb8491019c' THEN
    RAISE EXCEPTION 'lancamento_opcoes_pos: _seed_tenant_defaults nao ficou no DEPOIS esperado (eb4068c29d4bbf3712526cbb8491019c)' USING ERRCODE = 'P0001';
  END IF;
  -- ACL do seed preservada: so postgres + service_role executam
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._seed_tenant_defaults(uuid)')
                   AND coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}' AND p.prosecdef)
     OR has_function_privilege('anon', 'public._seed_tenant_defaults(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._seed_tenant_defaults(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'lancamento_opcoes_pos: ACL/secdef de _seed_tenant_defaults mudou' USING ERRCODE = 'P0001';
  END IF;
  -- as 5 funcoes: DEFINER + search_path=public; sem EXECUTE para PUBLIC
  FOREACH v_o IN ARRAY ARRAY[to_regprocedure('public._lancamento_valores_core(uuid)'), to_regprocedure('public._lancamento_uso_core(uuid)'),
                             to_regprocedure('public.lancamento_opcao_salvar(uuid,text)'), to_regprocedure('public.lancamento_opcao_excluir(uuid)'),
                             to_regprocedure('public.lancamento_opcoes_uso()')]::oid[] LOOP
    IF v_o IS NULL OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_o AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']) THEN
      RAISE EXCEPTION 'lancamento_opcoes_pos: funcao ausente ou fora do padrao DEFINER/search_path (%)', v_o USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
              WHERE p.proname IN ('_lancamento_valores_core', '_lancamento_uso_core', 'lancamento_opcao_salvar', 'lancamento_opcao_excluir', 'lancamento_opcoes_uso')
                AND p.pronamespace = 'public'::regnamespace AND a.grantee = 0)
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.proname IN ('_lancamento_valores_core', '_lancamento_uso_core', 'lancamento_opcao_salvar', 'lancamento_opcao_excluir', 'lancamento_opcoes_uso')
                  AND p.pronamespace = 'public'::regnamespace AND p.proacl IS NULL) THEN
    RAISE EXCEPTION 'lancamento_opcoes_pos: PUBLIC com EXECUTE' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.lancamento_opcao_salvar(uuid,text)', 'EXECUTE') OR has_function_privilege('anon', 'public.lancamento_opcao_excluir(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.lancamento_opcoes_uso()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.lancamento_opcao_salvar(uuid,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.lancamento_opcao_excluir(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.lancamento_opcoes_uso()', 'EXECUTE')
     OR has_function_privilege('anon', 'public._lancamento_valores_core(uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._lancamento_valores_core(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._lancamento_uso_core(uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._lancamento_uso_core(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'lancamento_opcoes_pos: grants de EXECUTE errados' USING ERRCODE = 'P0001';
  END IF;
  -- tabela: authenticated SO le; anon nada
  IF NOT has_table_privilege('authenticated', 'public.lancamento_opcoes', 'SELECT')
     OR has_table_privilege('authenticated', 'public.lancamento_opcoes', 'INSERT') OR has_table_privilege('authenticated', 'public.lancamento_opcoes', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.lancamento_opcoes', 'DELETE') OR has_table_privilege('authenticated', 'public.lancamento_opcoes', 'TRUNCATE')
     OR has_table_privilege('anon', 'public.lancamento_opcoes', 'SELECT') OR has_table_privilege('anon', 'public.lancamento_opcoes', 'INSERT')
     OR has_table_privilege('anon', 'public.lancamento_opcoes', 'UPDATE') OR has_table_privilege('anon', 'public.lancamento_opcoes', 'DELETE') THEN
    RAISE EXCEPTION 'lancamento_opcoes_pos: privilegios da tabela errados (authenticated so SELECT; anon nada)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.lancamento_opcoes'::regclass AND c.relrowsecurity) THEN
    RAISE EXCEPTION 'lancamento_opcoes_pos: RLS desligada' USING ERRCODE = 'P0001';
  END IF;
  -- toda loja tem opcoes; todo numero em uso tem opcao (seed completo)
  SELECT count(*) INTO v_n FROM public.tenants t WHERE NOT EXISTS (SELECT 1 FROM public.lancamento_opcoes o WHERE o.tenant_id = t.id);
  IF v_n > 0 THEN
    RAISE EXCEPTION 'lancamento_opcoes_pos: % loja(s) sem opcao de Lancamento', v_n USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_n FROM public.tenants t CROSS JOIN LATERAL public._lancamento_uso_core(t.id) u
   WHERE NOT EXISTS (SELECT 1 FROM public.lancamento_opcoes o WHERE o.tenant_id = t.id AND o.numero = u.numero);
  IF v_n > 0 THEN
    RAISE EXCEPTION 'lancamento_opcoes_pos: % numero(s) em uso sem opcao correspondente', v_n USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

-- ======================================================================================================================================
-- 8) POLICY (o ULTIMO comando antes do COMMIT: o hook supautils prende ~23 tabelas de auth/storage/realtime ate o COMMIT)
-- ======================================================================================================================================
DROP POLICY IF EXISTS lancamento_opcoes_sel ON public.lancamento_opcoes;
CREATE POLICY lancamento_opcoes_sel ON public.lancamento_opcoes FOR SELECT
  USING (tenant_id = get_user_tenant_id());

NOTIFY pgrst, 'reload schema';

COMMIT;
