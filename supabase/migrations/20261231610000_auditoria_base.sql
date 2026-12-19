-- Auditoria global (Deploy B, Task 2, parte 1 de 3): a BASE do novo registro de auditoria. SO ACRESCENTA: as duas funcoes gravadoras (fn_audit e
-- _audit_evento_secao) continuam como estao - quem as troca e a 20261231620000. Plano: docs/superpowers/plans/2026-12-18-auditoria-global.md (Task 2; D1, D5, D8)
-- e desenho docs/superpowers/specs/2026-12-18-auditoria-global-design.md (4.1, 4.2).
--   1. audit_log ganha 6 colunas, todas NULAS, sem default, sem NOT NULL, sem CHECK/FK/indice (os indices vem na 660000): verbo text, modelo_id uuid, rotulo text,
--      origem text (pessoa | sistema), motivo text, salvar_id uuid. ADD COLUMN nulo e so catalogo (ms), mas pega ACCESS EXCLUSIVE em audit_log ate o COMMIT: por isso o ALTER e o
--      PENULTIMO passo do arquivo (so a checagem final vem depois) - a trava dura o menos possivel, mesmo com um comando por ida e volta de rede. lock_timeout 1500ms (55P03 = nada
--      mudou, rode de novo). As funcoes nascem ANTES das colunas (o plpgsql nao confere coluna ao criar). As linhas de hoje ficam com as 6 colunas nulas ate a 670000 (passado);
--      historico_modelo e os 3 extratos NAO leem as colunas novas.
--   2. audit_falhas NOVA (id, created_at, tabela, operacao, sqlstate, mensagem, user_id, tenant_id): para onde vai a falha de uma auditoria COMUM (a gravacao do
--      negocio segue). RLS ligada, SEM policy, REVOKE ALL de PUBLIC/anon/authenticated: so o servidor (e a RPC DEFINER da Task 4) le. Indice so em created_at.
--   3. 7 funcoes NOVAS (nenhuma existia; EXECUTE so para service_role - inv. 9: quem as chama e o fn_audit, DEFINER, e a RPC DEFINER da Task 4):
--        _audit_vira(jsonb,text)  _audit_verbo(text,text,jsonb)  _audit_critica(text,text)  _audit_ficha(jsonb)  - IMMUTABLE de verdade (so olham os argumentos);
--        _audit_exige_ator()      - a CHAVE do autor obrigatorio, nasce FALSE (a 690000 liga, DEPOIS do site novo); STABLE de proposito (nunca inlinavel);
--        _audit_autor()           - quem fez: login, depois o cabecalho da chave de servico (so role service_role), depois "Sistema (motivo)"; STABLE DEFINER;
--        _audit_acao(...)         - grava UMA acao nomeada (RPCs de acao que o gatilho de campo nao enxerga); critica = a falha RECUSA a gravacao (auditoria_obrigatoria).
--      Nenhuma delas e chamada por quem ja existe: ate a 620000 o sistema grava exatamente como antes.
-- ACCEPTED-MD5 (md5 do pg_get_functiondef; todas NOVAS = ANTES ausente):
--   public._audit_vira(jsonb,text)  ANTES (ausente: funcao NOVA)  DEPOIS 238c83e980f22e06ec1ba6364d90c6b0
--   public._audit_verbo(text,text,jsonb)  ANTES (ausente: funcao NOVA)  DEPOIS 08c3b4e28a7540713f136e37d18efca5
--   public._audit_critica(text,text)  ANTES (ausente: funcao NOVA)  DEPOIS e527685b2e8be8268041def098ab883f
--   public._audit_ficha(jsonb)  ANTES (ausente: funcao NOVA)  DEPOIS a2bc6cbad1383eb435c851c30f16f009
--   public._audit_exige_ator()  ANTES (ausente: funcao NOVA)  DEPOIS 595d6063a789208ad8bfb6e41a42d5ae
--   public._audit_autor()  ANTES (ausente: funcao NOVA)  DEPOIS 9818d76a40e0b4fbc2225d322b5ab44b
--   public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)  ANTES (ausente: funcao NOVA)  DEPOIS 216e0868db2e6f8e7b4b9888ebea3807
-- Guarda: as dependencias existem (audit_log, fn_audit, _audit_evento_secao, auth.uid, users); o servidor e PG 17+ (pg_input_is_valid - as funcoes nao usam bloco EXCEPTION para ler cabecalho/claims);
-- cada coluna que ja existir tem o tipo certo; audit_falhas, se ja existir, tem as colunas certas; cada funcao ou nao existe ou esta no DEPOIS (idempotente; texto desconhecido = P0001
-- `audg610_texto`, NADA muda). Se a chave _audit_exige_ator ja estiver LIGADA (690000), a ida RECUSA (`audg610_chave_ligada`): reaplicar a base desligaria a chave calada.
-- ORDEM: depois da 600000 e ANTES da 620000 (banco ANTES do site). Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- Volta: supabase/rollback/20261231610000_auditoria_base_down.sql (so GUARDA: nada a desfazer, as colunas/tabela/funcoes ficam inertes) e _down_drop.sql (opcional, DEPOIS, horario calmo; apaga tudo).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
  n bigint;
BEGIN
  IF to_regclass('public.audit_log') IS NULL OR to_regclass('public.users') IS NULL OR to_regprocedure('public.fn_audit()') IS NULL
     OR to_regprocedure('public._audit_evento_secao(uuid,uuid,text,text,jsonb)') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'audg610_dep: audit_log/users/fn_audit/_audit_evento_secao/auth.uid ausentes - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('pg_input_is_valid(text,text)') IS NULL THEN
    RAISE EXCEPTION 'audg610_pg16: o servidor nao tem pg_input_is_valid (Postgres 15 ou menor) - as funcoes de autor dependem dela; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES ('verbo', 'text'), ('modelo_id', 'uuid'), ('rotulo', 'text'), ('origem', 'text'), ('motivo', 'text'), ('salvar_id', 'uuid')) AS x(col, tipo) LOOP
    SELECT format_type(a.atttypid, a.atttypmod) INTO v FROM pg_attribute a
     WHERE a.attrelid = 'public.audit_log'::regclass AND a.attname = r.col AND a.attnum > 0 AND NOT a.attisdropped;
    IF v IS NOT NULL AND v <> r.tipo THEN
      RAISE EXCEPTION 'audg610_coluna: audit_log.% ja existe com o tipo % (esperado %) - nada foi mudado', r.col, v, r.tipo USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regclass('public.audit_falhas') IS NOT NULL THEN
    SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v FROM pg_attribute a
     WHERE a.attrelid = 'public.audit_falhas'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
    IF v IS DISTINCT FROM 'id:uuid,created_at:timestamp with time zone,tabela:text,operacao:text,sqlstate:text,mensagem:text,user_id:uuid,tenant_id:uuid' THEN
      RAISE EXCEPTION 'audg610_falhas: audit_falhas ja existe com outras colunas (%) - nada foi mudado', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._audit_vira(jsonb,text)', '238c83e980f22e06ec1ba6364d90c6b0', '_audit_vira'),
      ('public._audit_verbo(text,text,jsonb)', '08c3b4e28a7540713f136e37d18efca5', '_audit_verbo'),
      ('public._audit_critica(text,text)', 'e527685b2e8be8268041def098ab883f', '_audit_critica'),
      ('public._audit_ficha(jsonb)', 'a2bc6cbad1383eb435c851c30f16f009', '_audit_ficha'),
      ('public._audit_exige_ator()', '595d6063a789208ad8bfb6e41a42d5ae', '_audit_exige_ator'),
      ('public._audit_autor()', '9818d76a40e0b4fbc2225d322b5ab44b', '_audit_autor'),
      ('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)', '216e0868db2e6f8e7b4b9888ebea3807', '_audit_acao')
    ) AS x(sig, depois, nome) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF r.nome = '_audit_exige_ator' AND v = 'fafd37b7ffdfbeccd2c04fb39a207c9a' THEN
        RAISE EXCEPTION 'audg610_chave_ligada: a chave _audit_exige_ator ja esta LIGADA (690000); reaplicar a base a desligaria calada - rode o 20261231690000_auditoria_exige_ator_down antes; nada foi mudado' USING ERRCODE = 'P0001';
      END IF;
      IF v <> r.depois THEN
        RAISE EXCEPTION 'audg610_texto: % ja existe com texto desconhecido (md5 %) - nada foi mudado', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- 2. onde vai a falha da auditoria comum (so o servidor mexe)
CREATE TABLE IF NOT EXISTS public.audit_falhas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  tabela text,
  operacao text,
  sqlstate text,
  mensagem text,
  user_id uuid,
  tenant_id uuid
);
CREATE INDEX IF NOT EXISTS idx_audit_falhas_created ON public.audit_falhas (created_at DESC);
ALTER TABLE public.audit_falhas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.audit_falhas FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE public.audit_falhas IS 'Falhas do registro de auditoria COMUM (a gravacao do negocio seguiu). Sem policy: so o servidor le. Auditoria global, 20261231610000.';

-- 3. as 7 funcoes novas
CREATE OR REPLACE FUNCTION public._audit_vira(_dados jsonb, _campo text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_de jsonb;
  v_pa jsonb;
  v_de_on boolean;
  v_pa_on boolean;
BEGIN
  -- Como um campo do de->para virou: 'liga' (estava desligado = nulo ou false, e ficou ligado = verdadeiro, data, texto, numero),
  -- 'desliga' (o contrario) ou nulo (nao e um de->para, o campo nao mudou de lado, so trocou o valor). Pura: so olha o jsonb recebido.
  IF jsonb_typeof(_dados) IS DISTINCT FROM 'object' OR jsonb_typeof(_dados -> _campo) IS DISTINCT FROM 'object' THEN
    RETURN NULL;
  END IF;
  v_de := coalesce(_dados -> _campo -> 'de', 'null'::jsonb);
  v_pa := coalesce(_dados -> _campo -> 'para', 'null'::jsonb);
  v_de_on := v_de NOT IN ('null'::jsonb, 'false'::jsonb);
  v_pa_on := v_pa NOT IN ('null'::jsonb, 'false'::jsonb);
  IF NOT v_de_on AND v_pa_on THEN
    RETURN 'liga';
  END IF;
  IF v_de_on AND NOT v_pa_on THEN
    RETURN 'desliga';
  END IF;
  RETURN NULL;
END
$function$;

CREATE OR REPLACE FUNCTION public._audit_verbo(_tabela text, _op text, _dados jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_x text;
  v_ap jsonb;
  v_de jsonb;
  v_pa text;
  v_dt text;
BEGIN
  -- A REGRA UNICA de verbo do registro de auditoria (desenho 4.2). Entrada: a tabela, a operacao no vocabulario da coluna `acao`
  -- (criar | editar | excluir; mais `salvar` = registro de secao; INSERT/UPDATE/DELETE tambem valem) e o de->para {campo:{de,para}}.
  -- As regras de campo SO valem em `editar` (a ficha do excluido traz status {de:'recebido',para:null} e nao pode virar "desmarcou").
  -- Precedencia quando mudam varios campos: fechamentos (custo, preco varejo, preco atacado, lacrado) -> lancamento -> envio a Explosao -> etapa.
  -- Sem regra que case = editou. Op desconhecida = nulo. IMMUTABLE de verdade: so olha os argumentos (espelho TS: tests/fixtures/audit-verbo-casos.ts).
  IF _op IS NULL THEN
    RETURN NULL;
  END IF;
  IF _op = 'salvar' THEN
    RETURN 'salvou';
  END IF;
  IF _op IN ('criar', 'INSERT') THEN
    RETURN 'criou';
  END IF;
  IF _op IN ('excluir', 'DELETE') THEN
    RETURN 'excluiu';
  END IF;
  IF _op NOT IN ('editar', 'UPDATE') THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(_dados) IS DISTINCT FROM 'object' THEN
    RETURN 'editou';
  END IF;
  IF _tabela = 'modelos' THEN
    v_x := public._audit_vira(_dados, 'custo_fechado_em');
    IF v_x = 'liga' THEN RETURN 'fechou_custo'; ELSIF v_x = 'desliga' THEN RETURN 'reabriu_custo'; END IF;
    v_x := public._audit_vira(_dados, 'preco_varejo_fechado_em');
    IF v_x = 'liga' THEN RETURN 'fechou_preco_varejo'; ELSIF v_x = 'desliga' THEN RETURN 'reabriu_preco_varejo'; END IF;
    v_x := public._audit_vira(_dados, 'preco_atacado_fechado_em');
    IF v_x = 'liga' THEN RETURN 'fechou_preco_atacado'; ELSIF v_x = 'desliga' THEN RETURN 'reabriu_preco_atacado'; END IF;
    v_x := public._audit_vira(_dados, 'lacrado');
    IF v_x = 'liga' THEN RETURN 'fechou_lacrado'; ELSIF v_x = 'desliga' THEN RETURN 'reabriu_lacrado'; END IF;
    v_x := public._audit_vira(_dados, 'lancado');
    IF v_x = 'liga' THEN RETURN 'lancou'; ELSIF v_x = 'desliga' THEN RETURN 'desfez_lancamento'; END IF;
    v_x := public._audit_vira(_dados, 'enviado_cad');
    IF v_x = 'liga' THEN RETURN 'enviou_explosao'; ELSIF v_x = 'desliga' THEN RETURN 'voltou_desenvolvimento'; END IF;
    IF _dados ? 'status_desenvolvimento' OR _dados ? 'status_planejamento' OR _dados ? 'status_etapa_pl' THEN
      RETURN 'mudou_etapa';
    END IF;
  ELSIF _tabela = 'cad' THEN
    v_x := public._audit_vira(_dados, 'enviado_corte');
    IF v_x = 'liga' THEN RETURN 'enviou_pcp'; ELSIF v_x = 'desliga' THEN RETURN 'reverteu_corte'; END IF;
    IF _dados -> 'direcionamento_status' ->> 'para' = 'separado' AND coalesce(_dados -> 'direcionamento_status' ->> 'de', '') <> 'separado' THEN
      RETURN 'confirmou_direcionamento';
    END IF;
  ELSIF _tabela = 'controle_qualidade' THEN
    v_x := public._audit_vira(_dados, 'confirmado_at');
    IF v_x = 'liga' THEN RETURN 'confirmou_cq'; ELSIF v_x = 'desliga' THEN RETURN 'desmarcou_cq'; END IF;
    v_x := public._audit_vira(_dados, 'confirmado_pos_at');
    IF v_x = 'liga' THEN RETURN 'confirmou_cq'; ELSIF v_x = 'desliga' THEN RETURN 'desmarcou_cq'; END IF;
  ELSIF _tabela IN ('modelo_servico_mo', 'producao_terceirizados') THEN
    v_ap := _dados -> 'aprovado' -> 'para';
    v_de := _dados -> 'aprovado' -> 'de';
    IF v_ap = 'true'::jsonb AND v_de IS DISTINCT FROM 'true'::jsonb THEN RETURN 'aprovou'; END IF;
    IF v_ap = 'false'::jsonb AND v_de IS DISTINCT FROM 'false'::jsonb THEN RETURN 'reprovou'; END IF;
  ELSIF _tabela IN ('ocs_tecido', 'ocs_aviamento', 'ocs_etiqueta', 'ocs_p_acabado', 'ocs_importado') THEN
    v_pa := _dados -> 'status' ->> 'para';
    v_dt := _dados -> 'status' ->> 'de';
    IF v_pa = 'recebido' AND v_dt IS DISTINCT FROM 'recebido' THEN RETURN 'recebeu'; END IF;
    IF v_pa = 'cancelado' AND v_dt IS DISTINCT FROM 'cancelado' THEN RETURN 'cancelou'; END IF;
    IF v_dt = 'recebido' AND v_pa IS DISTINCT FROM 'recebido' THEN RETURN 'desmarcou_recebimento'; END IF;
  ELSIF _tabela IN ('ocs_p_acabado_itens', 'ocs_importado_itens') THEN
    v_pa := _dados -> 'status' ->> 'para';
    v_dt := _dados -> 'status' ->> 'de';
    IF v_pa = 'recebido' AND v_dt IS DISTINCT FROM 'recebido' THEN RETURN 'recebeu'; END IF;
  ELSIF _tabela IN ('parcelas', 'parcelas_servico') THEN
    v_pa := _dados -> 'status' ->> 'para';
    v_dt := _dados -> 'status' ->> 'de';
    IF v_pa = 'pago' AND v_dt IS DISTINCT FROM 'pago' THEN RETURN 'pagou'; END IF;
    IF v_dt = 'pago' AND v_pa IS DISTINCT FROM 'pago' THEN RETURN 'desfez_pagamento'; END IF;
  ELSIF _tabela = 'colecoes' THEN
    v_pa := _dados -> 'status' ->> 'para';
    v_dt := _dados -> 'status' ->> 'de';
    IF v_pa = 'confirmada' AND v_dt IS DISTINCT FROM 'confirmada' THEN RETURN 'confirmou_otb'; END IF;
  ELSIF _tabela = 'lancamentos' THEN
    IF public._audit_vira(_dados, 'verificado') = 'liga' THEN RETURN 'verificou'; END IF;
  ELSIF _tabela IN ('ordens_saida_tecido', 'ordens_saida_aviamento') THEN
    IF public._audit_vira(_dados, 'baixado') = 'liga' THEN RETURN 'baixou_os'; END IF;
  END IF;
  RETURN 'editou';
END
$function$;

CREATE OR REPLACE FUNCTION public._audit_critica(_tabela text, _verbo text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Acao CRITICA (D5): se o registro de auditoria falhar, a gravacao do negocio e RECUSADA (as outras seguem e a falha vai para audit_falhas).
  -- Tabelas de acesso e de estoque: qualquer verbo. Parcela: so pagar e desfazer o pagamento. Card: so fechar/reabrir custo, preco e lacrado.
  -- `_verbo` nulo = decide so pela tabela (o fn_audit pergunta cedo, antes de calcular o verbo).
  IF _tabela IN ('estoque_tecido_baixas', 'users', 'user_roles', 'user_permissions', 'papeis', 'papel_permissoes') THEN
    RETURN true;
  END IF;
  IF _tabela IN ('parcelas', 'parcelas_servico') AND _verbo IN ('pagou', 'desfez_pagamento') THEN
    RETURN true;
  END IF;
  IF _tabela = 'modelos' AND _verbo IN ('fechou_custo', 'reabriu_custo', 'fechou_preco_varejo', 'reabriu_preco_varejo', 'fechou_preco_atacado', 'reabriu_preco_atacado', 'fechou_lacrado', 'reabriu_lacrado') THEN
    RETURN true;
  END IF;
  RETURN false;
END
$function$;

CREATE OR REPLACE FUNCTION public._audit_ficha(_row jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_out jsonb := '{}'::jsonb;
  r record;
  v_t text;
  v_item jsonb;
BEGIN
  -- A FICHA do registro excluido (D8): {campo:{de:valor,para:null}}, o mesmo formato do de->para que a tela antiga ja le.
  -- Fora: id, loja, carimbos (created_at, updated_at, rev, plan_rev), nulos, objeto/array > 2048 bytes e campo de foto/arquivo.
  -- Texto > 2000 caracteres NAO some: ficam os 2000 primeiros (uma observacao longa do excluido continua legivel). Pura, IMMUTABLE (jsonb_object nao e to_jsonb).
  IF jsonb_typeof(_row) IS DISTINCT FROM 'object' THEN
    RETURN NULL;
  END IF;
  FOR r IN SELECT e.key AS k, e.value AS v FROM jsonb_each(_row) AS e(key, value) LOOP
    CONTINUE WHEN r.k IN ('id', 'tenant_id', 'created_at', 'updated_at', 'rev', 'plan_rev');
    v_t := jsonb_typeof(r.v);
    CONTINUE WHEN v_t = 'null';
    v_item := jsonb_set('{"de":null,"para":null}'::jsonb, '{de}', r.v);
    IF v_t IN ('object', 'array') THEN
      CONTINUE WHEN r.k ~* 'foto|imagem|anexo|url|arquivo' OR length(r.v::text) > 2048;
    ELSIF v_t = 'string' AND length(r.v #>> '{}') > 2000 THEN
      v_item := jsonb_object(ARRAY['de', left(r.v #>> '{}', 2000), 'para', NULL]);
    END IF;
    v_out := jsonb_set(v_out, ARRAY[r.k], v_item);
  END LOOP;
  IF v_out = '{}'::jsonb THEN
    RETURN NULL;
  END IF;
  RETURN v_out;
END
$function$;

CREATE OR REPLACE FUNCTION public._audit_exige_ator()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- A CHAVE do autor obrigatorio (D1/D5). Desligada (false) ate a 20261231690000, que a liga DEPOIS do site novo: com ela ligada, uma gravacao critica pela
  -- chave de servico SEM o cabecalho do autor e recusada (auditoria_sem_autor). STABLE de proposito (nunca IMMUTABLE/inlinavel: a 690000 troca a constante).
  RETURN false;
END
$function$;

CREATE OR REPLACE FUNCTION public._audit_autor(OUT user_id uuid, OUT nome text, OUT origem text, OUT motivo text, OUT salvar_id uuid)
 RETURNS record
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_c text;
  v_claims jsonb;
  v_sub text;
  v_role text;
  v_hs text;
  v_h jsonb;
  v_ator text;
  v_clique text;
  v_uid uuid;
  v_nome text;
  v_decl text;
  v_desc boolean := false;
BEGIN
  -- QUEM fez (D1). Ordem: (1) o login (JWT: sub); (2) so com a chave de servico (role = service_role) o cabecalho x-sistrama-ator do servidor, se a pessoa existe em users;
  -- (3) senao "Sistema (<motivo>)": o motivo declarado em app.audit_motivo, ou servidor (chave de servico sem cabecalho), ou servidor: autor desconhecido
  -- (cabecalho com pessoa que nao existe), ou manutencao (sem claims: migration/psql), ou nao identificado (claims sem pessoa e sem chave de servico).
  -- O cabecalho de quem tem login comum ou anon e IGNORADO (RF-1). Texto vazio ('') em claims/cabecalho/motivo = ausente; lixo nao derruba a gravacao.
  v_c := nullif(current_setting('request.jwt.claims', true), '');
  IF v_c IS NOT NULL AND pg_input_is_valid(v_c, 'jsonb') THEN
    v_claims := v_c::jsonb;
    IF jsonb_typeof(v_claims) IS DISTINCT FROM 'object' THEN
      v_claims := NULL;
    END IF;
  END IF;
  v_sub := coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), nullif(v_claims ->> 'sub', ''));
  v_role := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), nullif(v_claims ->> 'role', ''));
  IF v_sub IS NOT NULL AND pg_input_is_valid(v_sub, 'uuid') THEN
    v_uid := v_sub::uuid;
    SELECT coalesce(u.nome, u.email) INTO v_nome FROM public.users u WHERE u.id = v_uid;
    user_id := v_uid;
    nome := v_nome;
    origem := 'pessoa';
    RETURN;
  END IF;
  IF v_role = 'service_role' THEN
    v_hs := nullif(current_setting('request.headers', true), '');
    IF v_hs IS NOT NULL AND pg_input_is_valid(v_hs, 'jsonb') THEN
      v_h := v_hs::jsonb;
      IF jsonb_typeof(v_h) = 'object' THEN
        v_ator := nullif(btrim(v_h ->> 'x-sistrama-ator'), '');
        v_clique := nullif(btrim(v_h ->> 'x-sistrama-salvar'), '');
        IF v_clique IS NOT NULL AND pg_input_is_valid(v_clique, 'uuid') THEN
          salvar_id := v_clique::uuid;
        END IF;
        IF v_ator IS NOT NULL AND pg_input_is_valid(v_ator, 'uuid') THEN
          v_uid := v_ator::uuid;
          SELECT coalesce(u.nome, u.email) INTO v_nome FROM public.users u WHERE u.id = v_uid;
          IF FOUND THEN
            user_id := v_uid;
            nome := v_nome;
            origem := 'pessoa';
            RETURN;
          END IF;
          v_desc := true;
        END IF;
      END IF;
    END IF;
  END IF;
  v_decl := left(nullif(btrim(current_setting('app.audit_motivo', true)), ''), 120);
  user_id := NULL;
  origem := 'sistema';
  IF v_decl IS NOT NULL THEN
    motivo := v_decl;
  ELSIF v_desc THEN
    motivo := 'servidor: autor desconhecido';
  ELSIF v_role = 'service_role' THEN
    motivo := 'servidor';
  ELSIF v_claims IS NULL AND v_role IS NULL THEN
    motivo := 'manutenção';
  ELSE
    motivo := 'não identificado';
  END IF;
  nome := 'Sistema (' || motivo || ')';
  RETURN;
END
$function$;

CREATE OR REPLACE FUNCTION public._audit_acao(_verbo text, _entidade text, _tabela text, _registro_id uuid, _tenant uuid, _descricao text, _dados jsonb, _critica boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_aut record;
  v_uid uuid;
  v_crit boolean := false;
  v_acao text;
  v_rot text;
  v_modelo uuid;
  v_msg text;
  v_sqlstate text;
BEGIN
  -- Grava UMA acao nomeada no registro de auditoria (as RPCs de acao que o gatilho de campo nao enxerga). `_critica` (ou a regra de _audit_critica):
  -- se o registro falhar, a gravacao do negocio e RECUSADA (auditoria_obrigatoria); se nao for critica, a falha vai para audit_falhas e a funcao devolve.
  v_crit := coalesce(_critica, false) OR public._audit_critica(_tabela, _verbo);
  v_acao := CASE _verbo WHEN 'criou' THEN 'criar' WHEN 'excluiu' THEN 'excluir' ELSE 'editar' END;
  SELECT * INTO v_aut FROM public._audit_autor();
  v_uid := v_aut.user_id;
  -- user_nome fica NULO quando a origem e o sistema (como as linhas de antes: os leitores antigos contam com isso); "Sistema (motivo)" e a leitura, por origem + motivo.
  IF v_crit AND public._audit_exige_ator() AND v_aut.origem = 'sistema' AND v_aut.motivo IN ('servidor', 'servidor: autor desconhecido') THEN
    RAISE EXCEPTION 'auditoria_sem_autor: %', coalesce(_tabela, '') USING ERRCODE = 'P0001';
  END IF;
  SELECT m.id, coalesce(nullif(m.ref, ''), m.nome) INTO v_modelo, v_rot FROM public.modelos m WHERE m.id = _registro_id;
  INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, verbo, modelo_id, rotulo, origem, motivo, salvar_id)
  VALUES (_tenant, v_aut.user_id, CASE WHEN v_aut.origem = 'sistema' THEN NULL ELSE v_aut.nome END, v_acao, _entidade, _tabela, _registro_id, _descricao, _dados, _verbo, v_modelo, v_rot, v_aut.origem, v_aut.motivo, v_aut.salvar_id);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  IF v_msg LIKE 'auditoria_sem_autor:%' THEN
    RAISE;
  END IF;
  IF v_crit THEN
    -- a CAUSA vai para o log do servidor (sobrevive ao rollback e nao chega ao navegador); o erro de quem chamou segue so com a tabela
    RAISE LOG 'auditoria_obrigatoria: tabela=% sqlstate=% mensagem=%', coalesce(_tabela, ''), v_sqlstate, left(v_msg, 500);
    RAISE EXCEPTION 'auditoria_obrigatoria: %', coalesce(_tabela, '') USING ERRCODE = 'P0001';
  END IF;
  BEGIN
    INSERT INTO public.audit_falhas (tabela, operacao, sqlstate, mensagem, user_id, tenant_id)
    VALUES (_tabela, 'ACAO', v_sqlstate, left(v_msg, 500), v_uid, _tenant);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN;
END
$function$;

-- grants (inv. 9: revogar dos TRES; funcao nova ja nasce sem PUBLIC, mas authenticated ganha X pela entrada de public)
REVOKE EXECUTE ON FUNCTION public._audit_vira(jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_vira(jsonb,text) TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_verbo(text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_verbo(text,text,jsonb) TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_critica(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_critica(text,text) TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_ficha(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_ficha(jsonb) TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_exige_ator() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_exige_ator() TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_autor() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_autor() TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean) TO service_role;

-- 1. as 6 colunas (nulas, sem default) - POR ULTIMO: o ACCESS EXCLUSIVE em audit_log so existe daqui ate o COMMIT (ver o cabecalho)
ALTER TABLE public.audit_log
  ADD COLUMN IF NOT EXISTS verbo text,
  ADD COLUMN IF NOT EXISTS modelo_id uuid,
  ADD COLUMN IF NOT EXISTS rotulo text,
  ADD COLUMN IF NOT EXISTS origem text,
  ADD COLUMN IF NOT EXISTS motivo text,
  ADD COLUMN IF NOT EXISTS salvar_id uuid;

DO $pos$
DECLARE
  r record;
  v text;
  n bigint;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._audit_vira(jsonb,text)', '238c83e980f22e06ec1ba6364d90c6b0', '_audit_vira'),
      ('public._audit_verbo(text,text,jsonb)', '08c3b4e28a7540713f136e37d18efca5', '_audit_verbo'),
      ('public._audit_critica(text,text)', 'e527685b2e8be8268041def098ab883f', '_audit_critica'),
      ('public._audit_ficha(jsonb)', 'a2bc6cbad1383eb435c851c30f16f009', '_audit_ficha'),
      ('public._audit_exige_ator()', '595d6063a789208ad8bfb6e41a42d5ae', '_audit_exige_ator'),
      ('public._audit_autor()', '9818d76a40e0b4fbc2225d322b5ab44b', '_audit_autor'),
      ('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)', '216e0868db2e6f8e7b4b9888ebea3807', '_audit_acao')
    ) AS x(sig, depois, nome) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'audg610_pos: % nao existe', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v <> r.depois THEN
      RAISE EXCEPTION 'audg610_pos: % ficou com md5 % (esperado %)', r.sig, v, r.depois USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = r.nome) <> 1 THEN
      RAISE EXCEPTION 'audg610_pos: % tem mais de 1 assinatura', r.nome USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0)
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'audg610_pos: % com EXECUTE errado (so service_role)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT count(*) INTO n FROM pg_attribute a
   WHERE a.attrelid = 'public.audit_log'::regclass AND a.attnum > 0 AND NOT a.attisdropped
     AND format('%s:%s', a.attname, format_type(a.atttypid, a.atttypmod)) IN ('verbo:text', 'modelo_id:uuid', 'rotulo:text', 'origem:text', 'motivo:text', 'salvar_id:uuid');
  IF n <> 6 THEN
    RAISE EXCEPTION 'audg610_pos: esperado 6 colunas novas em audit_log, achei %', n USING ERRCODE = 'P0001';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.audit_falhas'::regclass)
     OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.audit_falhas'::regclass)
     OR has_table_privilege('anon', 'public.audit_falhas', 'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated', 'public.audit_falhas', 'SELECT')
     OR has_table_privilege('authenticated', 'public.audit_falhas', 'INSERT') OR has_table_privilege('authenticated', 'public.audit_falhas', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.audit_falhas', 'DELETE') THEN
    RAISE EXCEPTION 'audg610_pos: audit_falhas tem de ter RLS ligada, nenhuma policy e nenhum privilegio para anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
