-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 6B do plano (decisoes D9 e R6 do dono): o card NAO sai da coluna enquanto um campo obrigatorio esta vazio. Vale so para a loja com a regra ligada (lista do super admin +
-- coluna escolhida: a mesma conta da funcao que diz se a regra esta ativa); sem isso a unica diferenca e UMA chamada (a que diz se a regra esta ativa) por lote derivado. Nao cria nada: so REDEFINE 3 funcoes (so kanban_mover e chamavel pelo navegador).
-- O QUE FAZ:
--   * _kanban_derivar_lote - o motor do kanban (fila adiada, gatilho de config, previa, gate de status): a saida da derivacao pura passa pelo teto do card (o limite: a coluna mais adiantada a que ele pode ir, contada a partir do status GRAVADO,
--     nunca da posicao derivada). O alvo so BAIXA; nunca sobe. Teto em coluna MANUAL (R6): o motor para na ultima coluna automatica antes dela (sem nenhuma, fica na 1a coluna) e o card nao fica "fixado". Card ja alem do teto nao recua.
--     Herdam o teto, sem serem redefinidas: _kanban_aplicar, a fila, kanban_definir_automatico, kanban_previa_recalculo e _kanban_status_gate (e quem le o gate: REF, Regerar REF, Integracao, Enviar a Explosao).
--   * kanban_mover - arrastar o card: destino alem do limite = acao 'bloquear_obrigatorio' (status atual, faltando = os campos), nada gravado; "soltar" grava o alvo COM o teto (nunca a coluna manual do teto); soltar cortado pelo teto
--     (alvo igual ao status atual com campo faltando) tambem devolve 'bloquear_obrigatorio'. O card fora do kanban (sem Ordem de Criacao ou lancado) tem as condicoes avaliadas aqui, como o gatilho da gravacao direta. Mesma assinatura e mesma forma
--     de resposta: so existe um valor novo de acao. O SITE ANTIGO nao conhece 'bloquear_obrigatorio' (a tela da Task 7/10B passa a traduzi-lo): banco ANTES do site; so afeta a loja com a regra ativa.
--   * _obrig_posicoes - a posicao que as portas (Sheet, massa, Importar, Integracao, envio) julgam: o card FIXADO a mao numa coluna manual passa a valer pela coluna em que ESTA (a mesma que a gravacao direta e o gatilho usam), nao pela derivada.
--     Aperta (fixado na coluna exigida ou depois, com a derivada antes) e afrouxa (fixado antes da coluna exigida, derivada depois). Card nao fixado: a posicao derivada JA com o teto. Sem Ordem e Reprovado: sem posicao, como hoje.
-- NAO MUDAM (de proposito): _kanban_derivar_puro (o espelho TS e as fixtures do kanban-auto ficam como estao), fn_kanban_status_guard (a gravacao direta e conferida pelo gatilho da 996000), kanban_restaurar e _kanban_regredir_modelo.
-- JANELA DO DEPLOY: banco ANTES do site (o site antigo mostra a recusa como acao desconhecida ate a tela nova subir). Nenhuma trava de tabela (so CREATE OR REPLACE): qualquer horario.
-- DEPENDE DE: 994000 (os 5 helpers, com o md5 exato) e das funcoes do motor do kanban. As migrations seguintes da frente que CITAM estas funcoes: nao desfazer sem desfazer antes as seguintes (LIFO).
-- VOLTA: supabase/rollback/20261231998500_obrig_saida_coluna_down.sql (devolve as 3 ao texto de ANTES; nao ha _down_drop porque nada novo e criado). Ela tem de sair ANTES do _down_drop da 994000 e da 995000 (que recusam enquanto uma
--   funcao as cita) e ANTES de qualquer volta que reaplique as migrations antigas dessas 3 funcoes.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TEMPOS MEDIDOS (copia local, 25/dez; Step 6 do brief; mesma maquina, antes e depois desta migration; ms):
--   kanban_previa_recalculo da loja inteira (640 cards elegiveis, regra ativa com o NCM exigido a partir da 4a coluna), 7 chamadas: ANTES mediana 1604 (1538 a 1862); DEPOIS mediana 1558 (1542 a 1597). Sem custo novo por lote.
--     "mudam": 292 ANTES, 95 DEPOIS: o teto segura o card que ainda nao tem o NCM (era para mudar; e o desejado: a previa bate com o que a fila aplica).
--   _kanban_derivar_lote, 20 cards de loja SEM regra: texto de saida identico (md5 daa60ac1870d266e584d835d84b913b7 antes e depois). 300 cards de uma vez, regra ativa: 254 ms ANTES, 266 ms DEPOIS.
--   editar_cards_em_massa, 300 cards num grupo, patch de categoria_principal_id (roda a REF por linha), cards completos, regra ativa, 2 rodadas:
--     kanban automatico DESLIGADO  ANTES 2755 / 2717  DEPOIS 2696 / 2669 (sem diferenca)
--     kanban automatico LIGADO     ANTES 4076 / 4121  DEPOIS 5977 / 5974 (+46%, ~6 ms por card: acima do limite de 5 s do plano)
--   CAUSA: a REF por linha chama _kanban_status_gate -> _kanban_derivar_lote com 1 card, e cada chamada agora paga _obrig_ativo (0,65 ms) e _obrig_colunas_efetivas 2x (3,4 ms cada, da 994000: a CTE dela e reavaliada a cada linha do
--   catalogo). Medido (so numa txn desfeita, nada gravado): com essa CTE MATERIALIZED a mesma massa fica em 3255 / 3265 ms LIGADO e 1274 / 1208 ms DESLIGADO (abaixo do ANTES). Esse conserto e de uma funcao da 994000 e nao
--   esta nesta migration (ver o relatorio da task).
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
-- =============================================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  IF to_regprocedure('public._obrig_ativo(uuid)') IS NULL OR to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])') IS NULL
     OR to_regprocedure('public._obrig_limite_puro(text[],jsonb,jsonb,text)') IS NULL OR to_regprocedure('public._obrig_destino_ok(text[],text,text)') IS NULL
     OR to_regprocedure('public._obrig_capar_derivacao(jsonb,text[],jsonb,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'obrig9985_dep: a 20261231994000_obrig_regua_veredito precisa estar aplicada antes (os helpers da regua nao existem)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT x.sig, x.md5 FROM (VALUES
      ('public._obrig_ativo(uuid)', '19efe57fbce83f6544594026159d8f62'),
      ('public._obrig_colunas_efetivas(uuid,boolean,text[])', 'aede07c7c6b55f91781241a76dbd19c4'),
      ('public._obrig_limite_puro(text[],jsonb,jsonb,text)', '591681625550b2678a0a6b81657569c3'),
      ('public._obrig_destino_ok(text[],text,text)', 'ec4fe0f1cf288e6bd0eb99d880e32693'),
      ('public._obrig_capar_derivacao(jsonb,text[],jsonb,jsonb)', '0fd865c8d577dd2a35b4d7738a6ec672')
    ) AS x(sig, md5) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.md5 THEN
      RAISE EXCEPTION 'obrig9985_dep: % com texto inesperado (md5 %) - a 994000 precisa estar aplicada e nada por cima; gere de novo', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public._avaliar_condicoes_kanban_core(uuid,uuid[])') IS NULL OR to_regprocedure('public._kanban_destino_drop_puro(text[],jsonb,jsonb,jsonb,text,boolean,text)') IS NULL
     OR to_regprocedure('public._kanban_derivar_puro(text[],jsonb,jsonb,jsonb,text,boolean)') IS NULL OR to_regprocedure('public._kanban_norm(text)') IS NULL THEN
    RAISE EXCEPTION 'obrig9985_dep: as funcoes do motor do kanban nao existem com a assinatura esperada' USING ERRCODE = 'P0001';
  END IF;
  -- uma assinatura so por nome
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_kanban_derivar_lote') <> 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'kanban_mover') <> 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_obrig_posicoes') <> 1 THEN
    RAISE EXCEPTION 'obrig9985_fn: as 3 funcoes nao existem exatamente com as assinaturas esperadas (ou ha sobrecarga estranha)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public._kanban_derivar_lote(uuid,uuid[],jsonb)', '0755d9ad499379295ba24c7a669daa76', 'dcfd076761f0880252f4a7bdc4e685f5'),
      ('public.kanban_mover(uuid,text)', '3359a79f9aa0594c2906d2fcc0341d88', 'f7ce55395ef60faeaec75f90eb821bab'),
      ('public._obrig_posicoes(uuid,uuid[])', 'cb801b066749bcd86402ca7dff0be450', '69553777f1c627febcff2e21683b8e4c')
    ) AS x(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig9985_fn: % com texto inesperado (md5 %) - outra mudanca por cima; gere de novo a partir do texto vivo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- public._kanban_derivar_lote(uuid,uuid[],jsonb)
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
  v_ob_int    jsonb;  -- D9: coluna exigida de cada campo obrigatorio no fluxo do card proprio; NULL = loja sem a regra ligada
  v_ob_cmp    jsonb;  -- idem, no fluxo do card comprado
  v_ids       uuid[];
  v_cond      jsonb;
BEGIN
  v_fluxo_int := public._kanban_fluxo(v_cfg, false);
  v_fluxo_cmp := public._kanban_fluxo(v_cfg, true);
  v_ob_int := CASE WHEN public._obrig_ativo(_tenant) THEN public._obrig_colunas_efetivas(_tenant, false, v_fluxo_int) END;
  v_ob_cmp := CASE WHEN public._obrig_ativo(_tenant) THEN public._obrig_colunas_efetivas(_tenant, true, v_fluxo_cmp) END;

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
    CROSS JOIN LATERAL (SELECT public._kanban_derivar_puro(e.fl, e.rq, e.ex, e.cd, e.st, e.eleg) AS d OFFSET 0) p  -- OFFSET 0: avalia 1× por modelo (sem isso o planner replica a chamada em cada coluna)
    -- D9: loja com a regra ligada, o alvo para no limite do card (o status GRAVADO, nunca a posicao derivada: seria recursao); sem a regra, a derivacao passa intacta
    CROSS JOIN LATERAL (SELECT CASE WHEN (CASE WHEN e.cmp THEN v_ob_cmp ELSE v_ob_int END) IS NULL THEN p.d
                                    ELSE public._obrig_capar_derivacao(p.d, e.fl, public._obrig_limite_puro(e.fl, CASE WHEN e.cmp THEN v_ob_cmp ELSE v_ob_int END, e.cd, e.st), e.rq) END AS d OFFSET 0) x;
END;
$function$;

-- public.kanban_mover(uuid,text)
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
  lim        jsonb;   -- D9: limite do card (a coluna mais adiantada a que ele pode ir) e os campos que faltam; NULL = loja sem a regra ligada
  v_ob_cond  jsonb;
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

  -- D9: com a regra dos obrigatorios ligada na loja, o destino nao passa do limite do card. A conta pura abaixo decide com o alvo SEM limite; por isso o limite vem ANTES dela.
  -- Card fora do kanban (sem Ordem de Criacao ou ja lancado) nao tem as condicoes avaliadas pela derivacao: avalia-as aqui, como o gatilho da gravacao direta faz.
  IF public._obrig_ativo(v_tenant) THEN
    v_ob_cond := CASE WHEN v_d.elegivel THEN v_d.cond
                      ELSE coalesce(public._avaliar_condicoes_kanban_core(v_tenant, ARRAY[_modelo_id]) -> _modelo_id::text, '{}'::jsonb) END;
    lim := public._obrig_limite_puro(v_d.fluxo, public._obrig_colunas_efetivas(v_tenant, v_d.origem IN ('revenda', 'importado'), v_d.fluxo), v_ob_cond, v_d.status_atual);
    IF NOT public._obrig_destino_ok(v_d.fluxo, lim ->> 'limite', _para) THEN
      v_acao := 'bloquear_obrigatorio';
      v_drop := jsonb_build_object('acao', v_acao, 'status', v_d.status_atual, 'faltando', coalesce(lim -> 'faltam', '[]'::jsonb));
    END IF;
  END IF;

  IF v_acao IS NULL THEN
    v_drop := public._kanban_destino_drop_puro(v_d.fluxo, v_d.reqs, v_d.exc, v_d.cond, v_d.status_atual, v_d.elegivel, _para);
    v_acao := v_drop ->> 'acao';
    v_novo := v_drop ->> 'status';
    -- D9: "soltar" grava o alvo COM o limite do lote, nao o da conta pura. Se o alvo e a propria coluna do card (fixado no limite ou depois dele), soltar nao o leva a lugar nenhum:
    -- com campo faltando e recusa com o nome do campo; sem campo faltando, nao ha o que fazer. Nunca "nada" calado quando e o obrigatorio que segura o card.
    IF lim IS NOT NULL AND v_acao = 'soltar' THEN
      IF public._kanban_norm(v_d.alvo) IS NOT DISTINCT FROM public._kanban_norm(v_d.status_atual) THEN
        IF jsonb_array_length(coalesce(lim -> 'faltam', '[]'::jsonb)) > 0 THEN
          v_acao := 'bloquear_obrigatorio';
          v_drop := jsonb_build_object('acao', v_acao, 'status', v_d.status_atual, 'faltando', lim -> 'faltam');
        ELSE
          v_acao := 'nada';
        END IF;
      ELSE
        v_novo := v_d.alvo;
      END IF;
    END IF;
  END IF;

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
$function$;

-- public._obrig_posicoes(uuid,uuid[])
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
  -- chave ligada: UMA derivacao para o lote inteiro (a mesma conta do gate de status, ja com o limite da saida de coluna); desligada: o status gravado
  IF v_ligado THEN
    SELECT coalesce(jsonb_object_agg(d.modelo_id::text, jsonb_build_object('derivavel', coalesce(d.derivavel, false), 'alvo', d.alvo, 'fixado', coalesce(d.fixado, false))), '{}'::jsonb)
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
                 -- card fixado a mao numa coluna manual: vale a coluna em que ele ESTA (a mesma que a gravacao direta e o gatilho usam), nao a derivada
                 WHEN coalesce((v_der -> b.id::text ->> 'derivavel')::boolean, false) AND (v_der -> b.id::text ->> 'alvo') IS NOT NULL AND coalesce((v_der -> b.id::text ->> 'fixado')::boolean, false) THEN b.status_desenvolvimento::text
                 WHEN coalesce((v_der -> b.id::text ->> 'derivavel')::boolean, false) AND (v_der -> b.id::text ->> 'alvo') IS NOT NULL THEN v_der -> b.id::text ->> 'alvo'
                 ELSE b.status_desenvolvimento::text
               END), 'null'::jsonb))
      FROM public.modelos b
     WHERE b.tenant_id = _tenant AND b.id = ANY (_ids)
  ), '{}'::jsonb);
END
$function$;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.depois FROM (VALUES
      ('public._kanban_derivar_lote(uuid,uuid[],jsonb)', 'dcfd076761f0880252f4a7bdc4e685f5'),
      ('public.kanban_mover(uuid,text)', 'f7ce55395ef60faeaec75f90eb821bab'),
      ('public._obrig_posicoes(uuid,uuid[])', '69553777f1c627febcff2e21683b8e4c')
    ) AS x(sig, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig9985_pos: % nao ficou no texto esperado (md5 %)', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- a ACL nao muda (CREATE OR REPLACE): o motor e as RPCs do navegador seguem como eram
  IF NOT has_function_privilege('authenticated', 'public.kanban_mover(uuid,text)', 'EXECUTE') OR has_function_privilege('anon', 'public.kanban_mover(uuid,text)', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure('public.kanban_mover(uuid,text)') AND a.privilege_type = 'EXECUTE' AND a.grantee = 0) THEN
    RAISE EXCEPTION 'obrig9985_pos: a ACL de kanban_mover mudou' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('authenticated', 'public._kanban_derivar_lote(uuid,uuid[],jsonb)', 'EXECUTE') OR has_function_privilege('anon', 'public._kanban_derivar_lote(uuid,uuid[],jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._obrig_posicoes(uuid,uuid[])', 'EXECUTE') OR has_function_privilege('anon', 'public._obrig_posicoes(uuid,uuid[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'obrig9985_pos: o motor ou a posicao ficou chamavel pelo navegador' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
