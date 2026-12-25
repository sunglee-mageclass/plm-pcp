-- Inverso de supabase/migrations/20261231998500_obrig_saida_coluna.sql: devolve as 5 funcoes (_kanban_derivar_lote, kanban_mover, _obrig_posicoes, _obrig_faltas_envio, _obrig_conferir_campos_envio) ao texto de ANTES (o vivo antes da 998500).
-- Nao ha _down_drop: a migration nao cria nada. Esta volta tem de sair ANTES dos _down_drop da 994000 e da 995000 (que so apagam os helpers quando nenhuma funcao os cita).
-- Idempotente: aceita o texto DEPOIS da 998500 ou o ANTES (2x = no-op); outro texto = P0001 obrig9985_down, nada muda. Sem trava de tabela (so CREATE OR REPLACE): qualquer horario.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public._kanban_derivar_lote(uuid,uuid[],jsonb)
--       ANTES  0755d9ad499379295ba24c7a669daa76
--       DEPOIS dcfd076761f0880252f4a7bdc4e685f5
--   public.kanban_mover(uuid,text)
--       ANTES  3359a79f9aa0594c2906d2fcc0341d88
--       DEPOIS f7ce55395ef60faeaec75f90eb821bab
--   public._obrig_posicoes(uuid,uuid[])
--       ANTES  cb801b066749bcd86402ca7dff0be450
--       DEPOIS 69553777f1c627febcff2e21683b8e4c
--   public._obrig_faltas_envio(uuid,uuid)
--       ANTES  d77372ae2d9839f8354d3158f75204e2
--       DEPOIS dfa2122252da400140470c854a714507
--   public._obrig_conferir_campos_envio(uuid,uuid,text,text)
--       ANTES  b60af0b232715aa1d6533d66b3683b9b
--       DEPOIS f40dfdf889f1fe1587e084eba68eb605
-- =============================================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public._kanban_derivar_lote(uuid,uuid[],jsonb)', '0755d9ad499379295ba24c7a669daa76', 'dcfd076761f0880252f4a7bdc4e685f5'),
      ('public.kanban_mover(uuid,text)', '3359a79f9aa0594c2906d2fcc0341d88', 'f7ce55395ef60faeaec75f90eb821bab'),
      ('public._obrig_posicoes(uuid,uuid[])', 'cb801b066749bcd86402ca7dff0be450', '69553777f1c627febcff2e21683b8e4c'),
      ('public._obrig_faltas_envio(uuid,uuid)', 'd77372ae2d9839f8354d3158f75204e2', 'dfa2122252da400140470c854a714507'),
      ('public._obrig_conferir_campos_envio(uuid,uuid,text,text)', 'b60af0b232715aa1d6533d66b3683b9b', 'f40dfdf889f1fe1587e084eba68eb605')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
        RAISE EXCEPTION 'obrig9985_down: % com texto inesperado (md5 %) - outra mudanca por cima; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- public._kanban_derivar_lote(uuid,uuid[],jsonb)
DO $r_0$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._kanban_derivar_lote(uuid,uuid[],jsonb)'))) = 'dcfd076761f0880252f4a7bdc4e685f5' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public._kanban_derivar_lote(_tenant uuid, _ids uuid[], _cfg jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(modelo_id uuid, origem text, status_atual text, elegivel boolean, fluxo text[], reqs jsonb, exc jsonb, cond jsonb, derivavel boolean, entrada text, alvo text, resultado text, fixado boolean, primeira_falha text, faltando text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cfg       jsonb := coalesce(_cfg, public._kanban_cfg(_tenant), '{}'::jsonb);
  v_fluxo_int text[];
  v_fluxo_cmp text[];
  v_ids       uuid[];
  v_cond      jsonb;
BEGIN
  v_fluxo_int := public._kanban_fluxo(v_cfg, false);
  v_fluxo_cmp := public._kanban_fluxo(v_cfg, true);

  SELECT array_agg(m.id) INTO v_ids
    FROM public.modelos m
   WHERE m.tenant_id = _tenant
     AND (_ids IS NULL OR m.id = ANY (_ids))
     AND coalesce(m.ordem_criacao_enviada, false)
     AND NOT coalesce(m.lancado, false);
  v_cond := CASE WHEN v_ids IS NULL THEN '{}'::jsonb
                 ELSE coalesce(public._avaliar_condicoes_kanban_core(_tenant, v_ids), '{}'::jsonb) END;

  RETURN QUERY
  WITH base AS (
    SELECT m.id AS mid,
           coalesce(m.origem, 'interno') AS org,
           m.status_desenvolvimento::text AS st,
           (coalesce(m.ordem_criacao_enviada, false) AND NOT coalesce(m.lancado, false)) AS eleg,
           (coalesce(m.origem, 'interno') IN ('revenda', 'importado')) AS cmp
      FROM public.modelos m
     WHERE m.tenant_id = _tenant
       AND (_ids IS NULL OR m.id = ANY (_ids))
  ), ent AS (
    SELECT b.*,
           CASE WHEN b.cmp THEN v_fluxo_cmp ELSE v_fluxo_int END AS fl,
           CASE WHEN b.cmp THEN coalesce(v_cfg -> 'revenda_kanban_requisitos', '{}'::jsonb)
                ELSE coalesce(v_cfg -> 'kanban_requisitos', '{}'::jsonb) END AS rq,
           CASE WHEN b.cmp THEN '{}'::jsonb
                ELSE coalesce(v_cfg -> 'kanban_requisitos_excecoes', '{}'::jsonb) END AS ex,
           coalesce(v_cond -> b.mid::text, '{}'::jsonb) AS cd
      FROM base b
  )
  SELECT e.mid, e.org, e.st, e.eleg, e.fl, e.rq, e.ex, e.cd,
         (x.d ->> 'derivavel')::boolean, x.d ->> 'entrada', x.d ->> 'alvo', x.d ->> 'resultado',
         (x.d ->> 'fixado')::boolean, x.d ->> 'primeiraFalha',
         ARRAY(SELECT f.v FROM jsonb_array_elements_text(x.d -> 'faltando') WITH ORDINALITY AS f(v, o) ORDER BY f.o)
    FROM ent e
    CROSS JOIN LATERAL (SELECT public._kanban_derivar_puro(e.fl, e.rq, e.ex, e.cd, e.st, e.eleg) AS d OFFSET 0) x;  -- OFFSET 0: avalia 1× por modelo (sem isso o planner replica a chamada em cada coluna)
END;
$function$
$sql$;
  END IF;
END
$r_0$;

-- public.kanban_mover(uuid,text)
DO $r_1$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.kanban_mover(uuid,text)'))) = 'f7ce55395ef60faeaec75f90eb821bab' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.kanban_mover(_modelo_id uuid, _para text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant   uuid;
  v_sis_ant  text := coalesce(current_setting('app.kanban_sistema', true), '');
  v_lote_ant text := coalesce(current_setting('app.kanban_lote', true), '');
  v_status   text;
  v_d        record;
  v_drop     jsonb;
  v_acao     text;
  v_novo     text;
  v_rev      integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo Criação não habilitado para esta loja.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.user_can_edit('criacao_desenvolvimento') THEN
    RAISE EXCEPTION 'Sem permissão para mover cards do Desenvolvimento.' USING ERRCODE = '42501';
  END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant IS NULL OR v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant — operação não permitida.' USING ERRCODE = '42501';
  END IF;

  -- FOR NO KEY UPDATE (fix round final): serializa 2 movers do mesmo card sem barrar o FOR KEY SHARE
  -- dos INSERTs nas tabelas-filhas (FK → modelos) — o UPDATE abaixo não mexe na chave.
  SELECT m.status_desenvolvimento INTO v_status
    FROM public.modelos m
   WHERE m.id = _modelo_id AND m.tenant_id = v_tenant
     FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public._kanban_ligado(v_tenant) THEN
    RAISE EXCEPTION 'O Kanban automático está desligado nesta loja.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_d FROM public._kanban_derivar_lote(v_tenant, ARRAY[_modelo_id]) LIMIT 1;
  v_drop := public._kanban_destino_drop_puro(v_d.fluxo, v_d.reqs, v_d.exc, v_d.cond, v_d.status_atual, v_d.elegivel, _para);
  v_acao := v_drop ->> 'acao';
  v_novo := v_drop ->> 'status';

  IF v_acao IN ('fixar', 'soltar', 'nada') THEN
    PERFORM set_config('app.kanban_sistema', 'manual', true);
    PERFORM set_config('app.kanban_lote', '', true);
    UPDATE public.modelos m
       SET status_desenvolvimento = CASE WHEN v_acao IN ('fixar', 'soltar') THEN v_novo ELSE m.status_desenvolvimento END,
           revisao_pendente = coalesce(m.revisao_pendente, '{}'::jsonb) - 'kanban'
     WHERE m.id = _modelo_id
       AND (   (v_acao IN ('fixar', 'soltar') AND m.status_desenvolvimento IS DISTINCT FROM v_novo)
            OR coalesce(m.revisao_pendente, '{}'::jsonb) ? 'kanban');
    PERFORM set_config('app.kanban_sistema', v_sis_ant, true);
    PERFORM set_config('app.kanban_lote', v_lote_ant, true);
  END IF;

  SELECT m.status_desenvolvimento, m.rev INTO v_status, v_rev FROM public.modelos m WHERE m.id = _modelo_id;
  RETURN jsonb_build_object(
    'acao', v_acao,
    'status', v_status,
    'faltando', coalesce(v_drop -> 'faltando', '[]'::jsonb),
    'rev', v_rev);
END;
$function$
$sql$;
  END IF;
END
$r_1$;

-- public._obrig_posicoes(uuid,uuid[])
DO $r_2$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._obrig_posicoes(uuid,uuid[])'))) = '69553777f1c627febcff2e21683b8e4c' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public._obrig_posicoes(_tenant uuid, _ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ligado boolean;
  v_der    jsonb := '{}'::jsonb;
BEGIN
  IF _tenant IS NULL OR _ids IS NULL OR cardinality(_ids) = 0 THEN
    RETURN '{}'::jsonb;
  END IF;
  v_ligado := public._kanban_ligado(_tenant);
  -- chave ligada: UMA derivacao para o lote inteiro (a mesma conta do gate de status); desligada: o status gravado
  IF v_ligado THEN
    SELECT coalesce(jsonb_object_agg(d.modelo_id::text, jsonb_build_object('derivavel', coalesce(d.derivavel, false), 'alvo', d.alvo)), '{}'::jsonb)
      INTO v_der
      FROM public._kanban_derivar_lote(_tenant, _ids) d;
  END IF;
  RETURN coalesce((
    SELECT jsonb_object_agg(b.id::text,
             coalesce(to_jsonb(
               CASE
                 -- sem Ordem de Criacao enviada = sem etapa (o card que voltou ao Planejamento guarda o status antigo, mas nao esta no kanban)
                 WHEN NOT coalesce(b.ordem_criacao_enviada, false) THEN NULL
                 -- Reprovado no Desenvolvimento ou no Planejamento: sem posicao
                 WHEN public._kanban_norm(b.status_desenvolvimento) = 'reprovado' OR public._kanban_norm(b.status_planejamento) = 'reprovado' THEN NULL
                 WHEN NOT v_ligado THEN b.status_desenvolvimento::text
                 WHEN coalesce((v_der -> b.id::text ->> 'derivavel')::boolean, false) AND (v_der -> b.id::text ->> 'alvo') IS NOT NULL THEN v_der -> b.id::text ->> 'alvo'
                 ELSE b.status_desenvolvimento::text
               END), 'null'::jsonb))
      FROM public.modelos b
     WHERE b.tenant_id = _tenant AND b.id = ANY (_ids)
  ), '{}'::jsonb);
END
$function$
$sql$;
  END IF;
END
$r_2$;

-- public._obrig_faltas_envio(uuid,uuid)
DO $r_3$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._obrig_faltas_envio(uuid,uuid)'))) = 'dfa2122252da400140470c854a714507' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public._obrig_faltas_envio(_tenant uuid, _modelo_id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_t    uuid;
  v_comp boolean;
  v_pos  text;
  v_ex   text[];
  v_cond jsonb;
BEGIN
  IF _modelo_id IS NULL THEN
    RETURN '{}'::text[];
  END IF;
  -- a loja que vale e SEMPRE a do card (M-2): nunca a de quem chama nem a recebida em _tenant (super admin envia card de outra loja); card que nao existe = nada a conferir
  SELECT m.tenant_id, coalesce(m.origem, 'interno') IN ('revenda', 'importado') INTO v_t, v_comp FROM public.modelos m WHERE m.id = _modelo_id;
  IF v_t IS NULL THEN
    RETURN '{}'::text[];
  END IF;
  -- loja sem a regra ligada, ou com o liga/desliga do envio desligado: o envio nao e travado
  IF NOT public._obrig_ativo(v_t) OR NOT coalesce((public._obrig_cfg(v_t) ->> 'exige_envio')::boolean, true) THEN
    RETURN '{}'::text[];
  END IF;
  -- exigidos pela posicao de AGORA do card (a mesma conta do gate do kanban; Reprovado = sem posicao = nada exigido)
  v_pos := public._obrig_posicoes(v_t, ARRAY[_modelo_id]) ->> _modelo_id::text;
  IF v_pos IS NULL THEN
    -- card FORA do kanban (Ordem de Criacao desligada): o portao do envio olha a coluna gravada, entao a conferencia tambem (senao desligar a Ordem antes de enviar dava a volta). Reprovado segue sem exigido
    SELECT m.status_desenvolvimento INTO v_pos FROM public.modelos m
     WHERE m.id = _modelo_id AND NOT coalesce(m.ordem_criacao_enviada, false) AND public._kanban_norm(m.status_planejamento) IS DISTINCT FROM 'reprovado';
  END IF;
  v_ex := public._obrig_exigidos(v_t, v_comp, v_pos);
  IF cardinality(v_ex) = 0 THEN
    RETURN '{}'::text[];
  END IF;
  -- vazio = a condicao nao e verdadeira no avaliador (card fora da resposta = tudo vazio: nunca passa sem conferir); a ordem e a do catalogo
  v_cond := coalesce(public._avaliar_condicoes_kanban_core(v_t, ARRAY[_modelo_id]) -> _modelo_id::text, '{}'::jsonb);
  RETURN ARRAY(SELECT e.k FROM unnest(v_ex) WITH ORDINALITY AS e(k, o) WHERE (v_cond -> e.k) IS DISTINCT FROM 'true'::jsonb ORDER BY e.o);
END
$function$
$sql$;
  END IF;
END
$r_3$;

-- public._obrig_conferir_campos_envio(uuid,uuid,text,text)
DO $r_4$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._obrig_conferir_campos_envio(uuid,uuid,text,text)'))) = 'f40dfdf889f1fe1587e084eba68eb605' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public._obrig_conferir_campos_envio(_tenant uuid, _modelo_id uuid, _observacoes_tecnicas text, _ficha_medida_url text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_t      uuid;
  v_comp   boolean;
  v_obs    text;
  v_ficha  text;
  v_un     text[] := '{}'::text[];
  v_pos    text;
  v_ex     text[];
  v_cond   jsonb;
  v_faltam text[];
BEGIN
  IF _modelo_id IS NULL THEN
    RETURN;
  END IF;
  -- a loja que vale e a do card (M-2); card que nao existe = nada a conferir. NAO depende do liga/desliga do envio: so da regra estar ligada na loja
  SELECT m.tenant_id, coalesce(m.origem, 'interno') IN ('revenda', 'importado'), m.observacoes_tecnicas, m.ficha_medida_url INTO v_t, v_comp, v_obs, v_ficha FROM public.modelos m WHERE m.id = _modelo_id;
  IF v_t IS NULL OR NOT public._obrig_ativo(v_t) THEN
    RETURN;
  END IF;
  -- o envio grava estes 2 valores no CAD, nao no card: o retrato do card nao os enxerga e a conferencia e pelos ARGUMENTOS (argumento NULL = nao mexe; so conta o que e diferente do que o card ja tem)
  IF _observacoes_tecnicas IS NOT NULL AND nullif(btrim(_observacoes_tecnicas), '') IS DISTINCT FROM nullif(btrim(v_obs), '') THEN
    v_un := v_un || 'col:observacoes_tecnicas'::text;
  END IF;
  IF _ficha_medida_url IS NOT NULL AND nullif(btrim(_ficha_medida_url), '') IS DISTINCT FROM nullif(btrim(v_ficha), '') THEN
    v_un := v_un || 'col:ficha_medida_url'::text;
  END IF;
  IF cardinality(v_un) = 0 THEN
    RETURN;
  END IF;
  v_pos := public._obrig_posicoes(v_t, ARRAY[_modelo_id]) ->> _modelo_id::text;
  IF v_pos IS NULL THEN
    -- card FORA do kanban (Ordem de Criacao desligada): vale a coluna gravada, a mesma do portao do envio
    SELECT m.status_desenvolvimento INTO v_pos FROM public.modelos m
     WHERE m.id = _modelo_id AND NOT coalesce(m.ordem_criacao_enviada, false) AND public._kanban_norm(m.status_planejamento) IS DISTINCT FROM 'reprovado';
  END IF;
  v_ex := public._obrig_exigidos(v_t, v_comp, v_pos);
  IF cardinality(v_ex) = 0 THEN
    RETURN;
  END IF;
  v_cond := coalesce(public._avaliar_condicoes_kanban_core(v_t, ARRAY[_modelo_id]) -> _modelo_id::text, '{}'::jsonb);
  v_faltam := public._obrig_veredito(v_ex, v_cond, v_un, true);
  IF cardinality(v_faltam) > 0 THEN
    PERFORM public._obrig_recusar(jsonb_build_object(_modelo_id::text, to_jsonb(v_faltam)));
  END IF;
END
$function$
$sql$;
  END IF;
END
$r_4$;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.antes FROM (VALUES
      ('public._kanban_derivar_lote(uuid,uuid[],jsonb)', '0755d9ad499379295ba24c7a669daa76'),
      ('public.kanban_mover(uuid,text)', '3359a79f9aa0594c2906d2fcc0341d88'),
      ('public._obrig_posicoes(uuid,uuid[])', 'cb801b066749bcd86402ca7dff0be450'),
      ('public._obrig_faltas_envio(uuid,uuid)', 'd77372ae2d9839f8354d3158f75204e2'),
      ('public._obrig_conferir_campos_envio(uuid,uuid,text,text)', 'b60af0b232715aa1d6533d66b3683b9b')
    ) AS x(sig, antes) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'obrig9985_down_pos: % nao voltou ao texto de antes (md5 %)', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT has_function_privilege('authenticated', 'public.kanban_mover(uuid,text)', 'EXECUTE') OR has_function_privilege('anon', 'public.kanban_mover(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'obrig9985_down_pos: a ACL de kanban_mover mudou' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
