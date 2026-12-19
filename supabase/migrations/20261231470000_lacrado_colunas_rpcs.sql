-- Lacrado: botao Fechar/Reabrir por RPC, com permissao propria (Task 1 do plano docs/superpowers/plans/2026-12-18-lacrado-fechar-trava-grade.md;
-- spec docs/superpowers/specs/2026-12-18-lacrado-fechar-trava-grade-design.md). So DADOS + RPCs + "a coluna `lacrado` so muda pela RPC"; a trava da
-- grade e a 480000 e a chave de permissao com delegacao e a 469000.
--   (1) modelos.lacrado_em timestamptz NULL e modelos.lacrado_por_nome text NULL (nome em TEXTO, SEM FK: sobrevive a exclusao do usuario, como
--       *_fechado_por_nome). CHECK "aberto nao tem autor": lacrado OR (em IS NULL AND por_nome IS NULL). SEM CHECK de par (D8): o lacrado ANTIGO
--       (lacrado = true gravado antes desta frente) fica com data e nome nulos e aparece como "Fechado", sem nome inventado.
--   (2) fechar_lacrado(_modelo_id, _rev_base) / reabrir_lacrado(_modelo_id): wrapper SECURITY DEFINER + _core SECURITY DEFINER (EXECUTE do _core revogado
--       dos 3). Wrapper: login (42501 'Nao autenticado') -> modulo criacao (42501 modulo_desligado: criacao) -> pagina Planejamento (42501
--       sem_permissao_pagina: ...) -> chave criacao_planejamento:fechar_lacrado via _pode_editar_preco (super admin PASSA; tenant_admin NAO fura) senao
--       42501 'fechar_sem_permissao: lacrado' -> _core. Fechar e reabrir exigem a MESMA chave.
--       _core: acha o card POR id E pela loja do chamador (P0002 'nao_encontrado: modelo', o mesmo p/ inexistente e outra loja; ANTES de qualquer trava, sem
--       tomar advisory de id alheio). ORDEM UNICA DE TRAVAS (D6, a mesma do salvar_card_planejamento): advisory do CARD (hashtext('cad:modelo_id:'||id)) ->
--       advisory do CAD (hashtext(cad.id::text), em ordem de id) -> modelos ... FOR UPDATE. Quem chega depois enxerga o estado do outro.
--       Ja lacrado = so DEVOLVE o estado (sem UPDATE: em/nome/rev nao mudam), ANTES de olhar _rev_base (duas abas fechando = a 2a apenas ve o resultado).
--       Fechar (card aberto): P0409 'conflito_versao: modelo' se _rev_base (quando NAO nulo) difere do rev (D7: a tela relê e pede de novo; o 1o
--       motivo, antes dos outros) -> P0001 'lacrado_reprovado' (status_planejamento OU status_desenvolvimento reprovado) -> P0001 'lacrado_sem_grade' (nenhuma
--       linha de modelo_grades com peca, pela mesma conta canonica da 480000) -> UPDATE das 3 colunas (nome = users.nome; hora = now()). Reabrir zera as 3
--       e NAO mexe no status_planejamento (o status e DERIVADO na exibicao, o gravado nunca muda). Reabrir reprovado funciona.
--       O UPDATE sobe o rev do card (gatilho trg_colab_rev) e vai para a Auditoria (audit_modelos: autor + hora; D10). Retorno: jsonb
--       {"lacrado": bool, "em": timestamptz|null, "por_nome": text|null, "rev": int}.
--   (3) _lacrado_grade_canon(_grades jsonb, _total integer) IMMUTABLE: a "grade canonica" {"t": total>=0, "g": {tamanho: n>0}} (leitura de celula igual a do
--       _salvar_cad_completo_core: numero ou texto numerico arredondado, qualquer outra coisa = 0). Usada aqui (lacrado_sem_grade) e pela trava da 480000.
--   (4) fn_lacrado_so_rpc() + trg_aab_lacrado_so_rpc BEFORE INSERT OR UPDATE ON modelos (INVOKER): a coluna `lacrado` (e as 2 novas) so mudam pelas 2
--       RPCs. Criterio = auth.uid() (como o trg_aab_custo_fechado; atravessa RPC DEFINER como salvar_card_planejamento): com JWT, sem a GUC
--       app.lacrado_rpc='on' (ligada SO pelos 2 _core, que a restauram), mudar qualquer das 3 colunas = 42501 'lacrado_so_por_rpc'. Cabecalho de
--       salvar_card_planejamento com `lacrado` IGUAL ao gravado passa (o UPDATE nao muda o valor); diferente e recusado (aba/site antigo nao contorna a
--       permissao). salvar_card_planejamento NAO e redefinida. Sem JWT (migration, psql, service_role, cron) passa.
-- ============================== TRAVA / HORARIO ==============================
-- ALTER TABLE modelos (2 colunas sem DEFAULT + CHECK NOT VALID + VALIDATE) e CREATE TRIGGER pegam ACCESS EXCLUSIVE em public.modelos (a tabela mais lida do
-- app) ate o COMMIT; a varredura do VALIDATE e curta (centenas/poucos milhares de linhas). HORARIO CALMO. lock_timeout 1500ms + ate 3 tentativas dentro do
-- proprio arquivo (1s entre elas): 55P03 = NADA mudou, e so rodar de novo. NAO toca auth/storage/realtime. Reaplicar com tudo no lugar NAO toma trava
-- nenhuma (cada passo so age se falta). Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- Idempotente: ADD COLUMN/CHECK/CREATE TRIGGER so quando faltam (guard em information_schema/pg_constraint/pg_trigger, SEM DROP TRIGGER na ida);
-- CREATE OR REPLACE das funcoes. Guarda de texto: cada funcao desta migration tem de estar AUSENTE ou no texto desta frente (md5 DEPOIS); fn_lacrado_so_rpc
-- aceita tambem o texto NEUTRO que o _down deixa (ida -> volta -> ida). Texto estranho = P0001 'lacrado470_dep: ...' e NADA muda.
-- ORDEM: entra DEPOIS da 20261231469000_lacrado_permissao (a delegacao da chave criacao_planejamento:fechar_lacrado) e RECUSA sem ela (md5 DEPOIS das 2 funcoes
-- no Passo 0); na volta o _down da 469000 recusa enquanto fechar_lacrado existir (rode o _down DESTA antes).
-- Volta: supabase/rollback/20261231470000_lacrado_colunas_rpcs_down.sql (apaga as 4 RPCs, neutraliza o gatilho; colunas e valores FICAM) e
-- supabase/rollback/20261231470000_lacrado_colunas_rpcs_down_drop.sql (opcional, DEPOIS, horario calmo: apaga gatilho, CHECK, colunas e as 2 funcoes).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

-- Passo 0: dependencias e guarda de texto (nada muda se algo estiver fora do esperado).
DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  IF to_regprocedure('public._pode_editar_preco(text)') IS NULL OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regprocedure('public.tenant_module_enabled(text)') IS NULL OR to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public._modelo_eh_reprovado(text,text)') IS NULL THEN
    RAISE EXCEPTION 'lacrado470_dep: _pode_editar_preco/_seg_exige_pagina/tenant_module_enabled/get_user_tenant_id/_modelo_eh_reprovado ausentes' USING ERRCODE = 'P0001';
  END IF;
  -- a permissao da chave tem de estar de pe ANTES das RPCs: com a 20261231469000 fora, quem nao tem a chave poderia concede-la (janela de escalada)
  IF md5(pg_get_functiondef(to_regprocedure('public._exige_delegacao_preco(jsonb,jsonb)'))) IS DISTINCT FROM '412e90613670839906a5f2b71092f892'
     OR md5(pg_get_functiondef(to_regprocedure('public.fn_preco_perm_so_rpc()'))) IS DISTINCT FROM '55fbb0240ee86c3d0f765a3a07826ba2' THEN
    RAISE EXCEPTION 'lacrado470_dep: aplique a 20261231469000_lacrado_permissao antes - _exige_delegacao_preco/fn_preco_perm_so_rpc ainda nao conhecem a chave criacao_planejamento:fechar_lacrado' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name = 'lacrado'
                   AND data_type = 'boolean' AND is_nullable = 'NO') THEN
    RAISE EXCEPTION 'lacrado470_dep: modelos.lacrado (boolean NOT NULL) ausente - aplique a 20261230110000 antes' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.fechar_lacrado(uuid,integer)',        'e276830b3ade04dd6a18d015e06bd767',  NULL::text),
      ('public.reabrir_lacrado(uuid)',               '90c406a80a3dec09778da40c6429c590', NULL::text),
      ('public._fechar_lacrado_core(uuid,integer)',  '5a04984cfe186a004187b6fab3606fd4',   NULL::text),
      ('public._reabrir_lacrado_core(uuid)',         'f2264de02d78e2f97f0bde818ef93ba2',   NULL::text),
      ('public._lacrado_grade_canon(jsonb,integer)', '6ad90cef6e158cd27496ed42264379b8',   NULL::text),
      ('public.fn_lacrado_so_rpc()',                 '77cf7c8fc6649cddcabb3f873b834893',     '63cf2b44b331577a374fff5e1b90e4c1')
    ) AS x(sig, depois, neutro) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v <> r.depois AND v IS DISTINCT FROM r.neutro THEN
        RAISE EXCEPTION 'lacrado470_dep: % com texto desconhecido (md5 %)', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- (1) colunas + CHECK "aberto nao tem autor" (so mexe na tabela se algo falta).
DO $colunas$
DECLARE
  i int;
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos'
            AND column_name IN ('lacrado_em', 'lacrado_por_nome')) < 2 THEN
        ALTER TABLE public.modelos
          ADD COLUMN IF NOT EXISTS lacrado_em timestamptz,
          ADD COLUMN IF NOT EXISTS lacrado_por_nome text;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.modelos'::regclass AND conname = 'modelos_lacrado_aberto_sem_autor_chk') THEN
        ALTER TABLE public.modelos ADD CONSTRAINT modelos_lacrado_aberto_sem_autor_chk
          CHECK (lacrado OR (lacrado_em IS NULL AND lacrado_por_nome IS NULL)) NOT VALID;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.modelos'::regclass AND conname = 'modelos_lacrado_aberto_sem_autor_chk' AND NOT convalidated) THEN
        ALTER TABLE public.modelos VALIDATE CONSTRAINT modelos_lacrado_aberto_sem_autor_chk;
      END IF;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'lacrado470: nao consegui a trava de public.modelos em 3 tentativas - nada mudou; rode de novo em horario calmo' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$colunas$;

COMMENT ON COLUMN public.modelos.lacrado_em IS 'Lacrado: quando o botao Fechar foi usado (NULL com lacrado = true = lacrado ANTIGO, sem data). So muda por fechar_lacrado/reabrir_lacrado.';
COMMENT ON COLUMN public.modelos.lacrado_por_nome IS 'Lacrado: nome (texto, sem FK) de quem usou o botao Fechar - informativo; sobrevive a exclusao do usuario. So muda por fechar_lacrado/reabrir_lacrado.';

-- (3) a grade canonica (IMMUTABLE; leitura de celula = a do _salvar_cad_completo_core).
CREATE OR REPLACE FUNCTION public._lacrado_grade_canon(_grades jsonb, _total integer)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    't', greatest(coalesce(_total, 0), 0),
    'g', coalesce((
      SELECT jsonb_object_agg(x.k, x.n)
        FROM (
          SELECT ce.key AS k,
                 CASE jsonb_typeof(ce.value)
                   WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0)
                   WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$'
                                            THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END)
                   ELSE 0
                 END AS n
            FROM jsonb_each(CASE WHEN jsonb_typeof(_grades) = 'object' THEN _grades ELSE '{}'::jsonb END) AS ce
        ) x
       WHERE x.n > 0), '{}'::jsonb));
$function$;

-- (4) a coluna so pela RPC (INVOKER: criterio auth.uid(), nao current_user).
CREATE OR REPLACE FUNCTION public.fn_lacrado_so_rpc()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  -- sem JWT (migration/psql/service_role/cron) e com a GUC ligada SO pelos 2 _core (que a restauram): passa.
  IF auth.uid() IS NULL OR coalesce(current_setting('app.lacrado_rpc', true), '') = 'on' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.lacrado IS TRUE OR NEW.lacrado_em IS NOT NULL OR NEW.lacrado_por_nome IS NOT NULL THEN
      RAISE EXCEPTION 'lacrado_so_por_rpc' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.lacrado IS DISTINCT FROM OLD.lacrado
        OR NEW.lacrado_em IS DISTINCT FROM OLD.lacrado_em
        OR NEW.lacrado_por_nome IS DISTINCT FROM OLD.lacrado_por_nome THEN
    RAISE EXCEPTION 'lacrado_so_por_rpc' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

-- (2) fechar_lacrado
CREATE OR REPLACE FUNCTION public._fechar_lacrado_core(_modelo_id uuid, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  m record;
  v_nome text;
  v_ant text;
BEGIN
  -- posse do card ANTES de qualquer trava (sem oraculo: id de outra loja e id inexistente dao o MESMO P0002; nao se toma advisory de id alheio).
  IF NOT EXISTS (SELECT 1 FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  -- ordem UNICA de travas (card -> CAD -> linha de modelos), a mesma do salvar_card_planejamento.
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  PERFORM pg_advisory_xact_lock(hashtext(c.id::text)) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;
  SELECT id, lacrado, rev, status_desenvolvimento, status_planejamento INTO m
    FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  IF NOT m.lacrado THEN
    -- a tela relê e pede de novo se outra pessoa salvou no meio (o 1o motivo: a grade lacrada e a que estava na tela)
    IF _rev_base IS NOT NULL AND m.rev IS DISTINCT FROM _rev_base THEN
      RAISE EXCEPTION 'conflito_versao: modelo' USING ERRCODE = 'P0409';
    END IF;
    IF public._modelo_eh_reprovado(m.status_desenvolvimento, m.status_planejamento) THEN
      RAISE EXCEPTION 'lacrado_reprovado' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (
         SELECT 1 FROM public.modelo_grades g
           CROSS JOIN LATERAL (SELECT public._lacrado_grade_canon(g.grades, g.grade_total) AS k) z
          WHERE g.modelo_id = _modelo_id AND ((z.k ->> 't')::integer > 0 OR z.k -> 'g' <> '{}'::jsonb)) THEN
      RAISE EXCEPTION 'lacrado_sem_grade' USING ERRCODE = 'P0001';
    END IF;
    SELECT nome INTO v_nome FROM public.users WHERE id = auth.uid();
    v_ant := current_setting('app.lacrado_rpc', true);
    PERFORM set_config('app.lacrado_rpc', 'on', true);
    UPDATE public.modelos
       SET lacrado = true, lacrado_em = now(), lacrado_por_nome = coalesce(nullif(btrim(v_nome), ''), 'Sem nome')
     WHERE id = m.id;
    PERFORM set_config('app.lacrado_rpc', coalesce(v_ant, ''), true);
  END IF;
  RETURN (SELECT jsonb_build_object('lacrado', lacrado, 'em', lacrado_em, 'por_nome', lacrado_por_nome, 'rev', rev)
            FROM public.modelos WHERE id = m.id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.fechar_lacrado(_modelo_id uuid, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'modulo_desligado: criacao' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  IF NOT public._pode_editar_preco('criacao_planejamento:fechar_lacrado') THEN
    RAISE EXCEPTION 'fechar_sem_permissao: lacrado' USING ERRCODE = '42501';
  END IF;
  RETURN public._fechar_lacrado_core(_modelo_id, _rev_base);
END;
$function$;

-- (2) reabrir_lacrado
CREATE OR REPLACE FUNCTION public._reabrir_lacrado_core(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  m record;
  v_ant text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  PERFORM pg_advisory_xact_lock(hashtext(c.id::text)) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;
  SELECT id, lacrado INTO m FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  IF m.lacrado THEN
    v_ant := current_setting('app.lacrado_rpc', true);
    PERFORM set_config('app.lacrado_rpc', 'on', true);
    UPDATE public.modelos SET lacrado = false, lacrado_em = NULL, lacrado_por_nome = NULL WHERE id = m.id;
    PERFORM set_config('app.lacrado_rpc', coalesce(v_ant, ''), true);
  END IF;
  RETURN (SELECT jsonb_build_object('lacrado', lacrado, 'em', lacrado_em, 'por_nome', lacrado_por_nome, 'rev', rev)
            FROM public.modelos WHERE id = m.id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.reabrir_lacrado(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'modulo_desligado: criacao' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  IF NOT public._pode_editar_preco('criacao_planejamento:fechar_lacrado') THEN
    RAISE EXCEPTION 'fechar_sem_permissao: lacrado' USING ERRCODE = '42501';
  END IF;
  RETURN public._reabrir_lacrado_core(_modelo_id);
END;
$function$;

-- grants (invariante 9: revogar dos TRES nos _core, na funcao de gatilho e no canon; wrapper so para authenticated/service_role)
REVOKE EXECUTE ON FUNCTION public._fechar_lacrado_core(uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._reabrir_lacrado_core(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._lacrado_grade_canon(jsonb, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_lacrado_so_rpc() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fechar_lacrado(uuid, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.reabrir_lacrado(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fechar_lacrado(uuid, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reabrir_lacrado(uuid) TO authenticated, service_role;

-- (4) o gatilho: logo depois do trg_aab_custo_fechado/trg_aab_seg_fechamento na ordem alfabetica (trg_aab_lacrado_so_rpc < trg_aab_seg_fechamento).
-- Guarda DEFINITION-AWARE (tgtype 23 = BEFORE INSERT OR UPDATE FOR EACH ROW); sem DROP TRIGGER na ida (traria trava em auth/storage/realtime).
DO $trg$
DECLARE
  v_ok boolean;
  v_existe boolean;
  v_lt text;
  v_tent int := 0;
BEGIN
  SELECT
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_aab_lacrado_so_rpc' AND NOT tgisinternal),
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_aab_lacrado_so_rpc' AND NOT tgisinternal
              AND tgenabled = 'O' AND tgfoid = 'public.fn_lacrado_so_rpc()'::regprocedure AND tgtype = 23 AND tgnargs = 0)
    INTO v_existe, v_ok;
  IF v_ok THEN
    RETURN;
  END IF;
  IF v_existe THEN
    RAISE EXCEPTION 'lacrado470_dep: trg_aab_lacrado_so_rpc existe divergente (desabilitado ou outra funcao/evento) - rode o _down_drop e reaplique a ida em horario calmo' USING ERRCODE = 'P0001';
  END IF;
  v_lt := current_setting('lock_timeout', true);
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      CREATE TRIGGER trg_aab_lacrado_so_rpc
        BEFORE INSERT OR UPDATE ON public.modelos
        FOR EACH ROW EXECUTE FUNCTION public.fn_lacrado_so_rpc();
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$trg$;

-- Pos-condicao: colunas, CHECK validado, gatilho, md5 das 6 funcoes, ACL e 1 assinatura por nome.
DO $pos$
DECLARE
  r record;
  v_oid oid;
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos'
        AND ((column_name = 'lacrado_em' AND data_type = 'timestamp with time zone') OR (column_name = 'lacrado_por_nome' AND data_type = 'text'))) <> 2 THEN
    RAISE EXCEPTION 'lacrado470_pos: colunas lacrado_em/lacrado_por_nome ausentes ou com tipo errado' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.modelos'::regclass AND contype = 'c' AND conname = 'modelos_lacrado_aberto_sem_autor_chk' AND convalidated) THEN
    RAISE EXCEPTION 'lacrado470_pos: CHECK modelos_lacrado_aberto_sem_autor_chk ausente ou nao validado' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_aab_lacrado_so_rpc' AND NOT tgisinternal
                   AND tgenabled = 'O' AND tgfoid = 'public.fn_lacrado_so_rpc()'::regprocedure AND tgtype = 23) THEN
    RAISE EXCEPTION 'lacrado470_pos: gatilho trg_aab_lacrado_so_rpc ausente ou divergente' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.fechar_lacrado(uuid,integer)',        'fechar_lacrado',        'e276830b3ade04dd6a18d015e06bd767',  true,  false),
      ('public.reabrir_lacrado(uuid)',               'reabrir_lacrado',       '90c406a80a3dec09778da40c6429c590', true,  false),
      ('public._fechar_lacrado_core(uuid,integer)',  '_fechar_lacrado_core',  '5a04984cfe186a004187b6fab3606fd4',   true,  true),
      ('public._reabrir_lacrado_core(uuid)',         '_reabrir_lacrado_core', 'f2264de02d78e2f97f0bde818ef93ba2',   true,  true),
      ('public._lacrado_grade_canon(jsonb,integer)', '_lacrado_grade_canon',  '6ad90cef6e158cd27496ed42264379b8',   false, true),
      ('public.fn_lacrado_so_rpc()',                 'fn_lacrado_so_rpc',     '77cf7c8fc6649cddcabb3f873b834893',     false, true)
    ) AS x(sig, nome, md5_depois, definer, sem_authenticated) LOOP
    v_oid := to_regprocedure(r.sig);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'lacrado470_pos: funcao % ausente', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF md5(pg_get_functiondef(v_oid)) <> r.md5_depois THEN
      RAISE EXCEPTION 'lacrado470_pos: % fora do texto desta frente', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = r.nome) <> 1 THEN
      RAISE EXCEPTION 'lacrado470_pos: % tem mais de 1 assinatura', r.nome USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', v_oid, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = v_oid AND x.grantee = 0) THEN
      RAISE EXCEPTION 'lacrado470_pos: % executavel por anon/PUBLIC', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF r.sem_authenticated AND has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'lacrado470_pos: % executavel por authenticated', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF NOT r.sem_authenticated AND NOT has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'lacrado470_pos: wrapper % sem EXECUTE para authenticated', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF r.definer AND NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']) THEN
      RAISE EXCEPTION 'lacrado470_pos: % sem SECURITY DEFINER/search_path=public', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
