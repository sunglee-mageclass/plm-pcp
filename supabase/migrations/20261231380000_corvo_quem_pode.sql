-- Corvo do Sheet, Fase 1, T3 (BANCO, 18/dez): "quem pode no lugar do usuario". A RPC `corvo_quem_pode` devolve os NOMES (nunca e-mail nem id) de ate 3 usuarios ativos da MESMA loja que podem preencher
-- cada item pendente que o corvo cita, e o mapa `_corvo_mapa_permissao` que a RPC le (condicao -> permissao). Desenho: docs/superpowers/specs/2026-12-17-mascote-corvo-design.md (5.5); plano:
-- docs/superpowers/plans/2026-12-17-corvo-fase-1.md (T3). O mapa e o ESPELHO SQL de `src/lib/corvo/permissao.ts` (`PAGINA_DA_CONDICAO` + `regraDoItem` + `PAGINAS_SEM_BYPASS_ADMIN`); o anti-drift
-- tests/integration/corvo-quem-pode.test.ts compara os dois lados em todo contexto (origem x OTB) e falha se um mudar sem o outro.
-- O QUE FAZ (2 CREATE OR REPLACE FUNCTION NOVAS + GRANT/REVOKE; nenhuma tabela, coluna, indice, gatilho ou policy; nenhum dado muda ao aplicar):
--   1) public._corvo_mapa_permissao() RETURNS TABLE(condicao, variante, perna, pagina) - LANGUAGE sql IMMUTABLE. 1 linha por (condicao, variante, perna, pagina). `perna`: `qualquer` (basta EDITAR uma das paginas),
--      `todas` (precisa EDITAR todas: o preco de venda = a chave de preco E o Planejamento) e `ver_qualquer` (precisa VER ao menos uma: o valor da M.O. = editar o Planejamento E ver algum custo). Uma regra vale
--      quando TODAS as pernas presentes valem. `variante` '' = a regra de sempre; `revenda` = a grade (grade_preenchida, grade_todas_variantes) do card de REVENDA e compartilhada (Planejamento OU Desenvolvimento);
--      `sem_otb` = a Colecao (colecao_preenchida) e texto livre na loja SEM o modulo OTB (so o Planejamento edita). A variante muda a regra INTEIRA da chave (nao soma). 37 condicoes do catalogo do kanban + as 3
--      pseudo-chaves `__sheet_plan`/`__sheet_dev`/`__sheet_compartilhado` (pendencias do Enviar a Explosao que nao sao condicao do catalogo). EXECUTE revogado de PUBLIC, anon e authenticated (so a RPC a le).
--   2) public.corvo_quem_pode(_modelo_id uuid, _condicoes text[]) RETURNS jsonb - LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public. Resposta: objeto { "<condicao>": ["Nome", ...] } so com as condicoes
--      PENDENTES que o CHAMADOR nao pode preencher; lista de 0 a 3 nomes distintos (sem diferenciar caixa), ordenada por nome; `[]` = pendente e ninguem da loja tem a permissao (nunca null). Chave AUSENTE = nao pendente,
--      o chamador pode, ou condicao desconhecida (ignorada, como o `regraDoItem` do TS). Regras (UMA so, um caminho de codigo, o mesmo predicado para o chamador e para os candidatos):
--        a) so responde a quem e da loja do modelo, esta ATIVO e ABRE o Sheet (ve `criacao_planejamento` OU `criacao_desenvolvimento`); senao `{}`. Modelo de outra loja, modelo inexistente, sem condicoes,
--           mais de 40 chaves, chamador inativo ou sem login = `{}` (sem erro: sem oraculo de existencia).
--        b) a pendencia vem do core do kanban (`_avaliar_condicoes_kanban_core`, nada e recalculado aqui): condicao do catalogo so entra se vale `false` la; a pseudo-chave `__...` nao tem pendencia propria.
--        c) pode(usuario, pagina) = permissao efetiva (`_perm_efetiva`: a excecao do usuario vence o papel) OU admin da loja (`user_roles` admin/tenant_admin) em pagina FORA da lista sem bypass (as 5 chaves de
--           preco/fechamento/lacrado, `integracao*`, `exportar_dados` - o mesmo `ehPaginaSemBypassAdmin` do front); super admin pode tudo. O item vale quando todas as pernas da regra valem.
--           A permissao efetiva de cada usuario ativo da loja e lida UMA vez por chamada (antes do laco das chaves) num jsonb `{usuario: {pagina: [ver, editar]}}` so com as paginas do mapa.
--           O mapa e o que o servidor aceita E o que a pessoa citada consegue USAR (ela precisa ter a TELA onde resolve): `lancado` = (Planejamento OU Lancamentos, como `lancar_modelo`) E VER o Planejamento
--           (o botao Lancar so existe no Sheet e no foguete da lista, os dois dentro do Planejamento); `servico_finalizado`/`grade_cortada_lancada` = so `producao_terceirizados`: `salvar_terceirizados`
--           tambem aceita `producao_etapas`, mas quem so tem Etapas nao abre PCP > Servicos (com o modulo `etapas_pl` desligado nao ha tela; ligado, o quadro so lista card com status_etapa_pl e o link
--           do corvo, /pcp/servicos, nega o acesso); `servico_aprovado`/`servico_mo_decidido` = `producao_servico_aprovacao` E ver o Planejamento OU o Desenvolvimento (a porta vale tambem para quem e citado;
--           quem aprova M.O. e so VE o Desenvolvimento continua citado - aceito de proposito).
--        d) quem tem a permissao do item (o chamador) nunca enumera ninguem: a chave some. O super admin nunca e listado; usuario inativo, de outra loja e sem nome tambem nao.
--        e) o contexto e decidido no servidor: origem SALVA do modelo (so `revenda` muda a grade) e o modulo OTB da loja (`_tenant_modulo_ligado`).
-- GUARDA (idempotente: aplicar de novo e no-op): as 4 dependencias que a RPC chama devem existir com o tipo de retorno de hoje (`corvo380_dep`: sao contrato, o texto delas nao e pinado); cada uma das 2 funcoes
--   AUSENTE (as 2 sao NOVAS) ou ja no DEPOIS; outro texto = P0001 `corvo380_fn` e nada muda. Pos-condicao (`corvo380_pos`): md5 DEPOIS das 2, 1 assinatura por nome, DEFINER/volatilidade/search_path, authenticated
--   e service_role executam a RPC e anon nao, o mapa sem EXECUTE para authenticated/anon, nenhuma entrada PUBLIC nas ACLs.
-- TRAVAS: so catalogo (CREATE OR REPLACE FUNCTION + GRANT/REVOKE); nenhuma trava de tabela, nada em auth/storage/realtime. Pode rodar a QUALQUER hora.
-- DEPLOY: banco ANTES do site, FORA do kit do Deploy A2 - o corvo sobe no deploy SEGUINTE. Site velho + banco novo: inofensivo (nada chama a RPC). Site novo + banco velho: a RPC nao existe e o corvo cai no texto
--   "peca a um administrador da loja" (sem nomes). A RPC depende de `_tenant_modulo_ligado` (Modularidade) e de `_avaliar_condicoes_kanban_core`/`_perm_efetiva`: o `_down` desta migration vem ANTES de qualquer
--   `_down_drop`/inverso que remova esses helpers.
-- VOLTA: SITE -> 20261231380000_corvo_quem_pode_down (DROP das 2 funcoes; nenhum dado). Nada gravado volta ou se perde: a frente nao grava dado.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza). Os 2 md5 DEPOIS foram PROVADOS aplicando numa txn revertida (harness dos testes).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._corvo_mapa_permissao()
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 1e5541f044a4a447f1e35181aeb24ffc
--   public.corvo_quem_pode(uuid,text[])
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS fe75eb901bdd76bef069b2adc8a15177
--   dependencias (existencia + tipo de retorno exigidos pela guarda; o texto delas NAO e pinado):
--     public._avaliar_condicoes_kanban_core(uuid,uuid[]) jsonb | public._perm_efetiva(uuid) TABLE(pagina text, pode_ver boolean, pode_editar boolean)
--     public._tenant_modulo_ligado(uuid,text) boolean | public.get_user_tenant_id() uuid
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias existem; as 2 funcoes ausentes ou no DEPOIS
-- ======================================================================================================================================
DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._avaliar_condicoes_kanban_core(uuid,uuid[])', 'jsonb'),
      ('public._perm_efetiva(uuid)', 'TABLE(pagina text, pode_ver boolean, pode_editar boolean)'),
      ('public._tenant_modulo_ligado(uuid,text)', 'boolean'),
      ('public.get_user_tenant_id()', 'uuid')
    ) AS f(sig, ret)
  LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'corvo380_dep: % ausente - aplique antes as migrations do kanban/modularidade/permissoes por papel', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := pg_get_function_result(to_regprocedure(r.sig));
    IF v IS DISTINCT FROM r.ret THEN
      RAISE EXCEPTION 'corvo380_dep: % devolve % (esperado %) - outra frente mexeu; gere de novo', r.sig, v, r.ret USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._corvo_mapa_permissao()', '1e5541f044a4a447f1e35181aeb24ffc'),
      ('public.corvo_quem_pode(uuid,text[])', 'fe75eb901bdd76bef069b2adc8a15177')
    ) AS f(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'corvo380_fn: % com texto inesperado (md5 %) - nao sobrescrevo', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- ======================================================================================================================================
-- 1) O MAPA condicao -> permissao (espelho SQL de src/lib/corvo/permissao.ts)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._corvo_mapa_permissao()
 RETURNS TABLE(condicao text, variante text, perna text, pagina text)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT v.condicao, v.variante, v.perna, v.pagina
    FROM (VALUES
      ('categoria_definida', '', 'qualquer', 'criacao_planejamento'),
      ('categoria_definida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('subcategoria1_definida', '', 'qualquer', 'criacao_planejamento'),
      ('subcategoria1_definida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('subcategoria2_definida', '', 'qualquer', 'criacao_planejamento'),
      ('subcategoria2_definida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('estilista_definido', '', 'qualquer', 'criacao_planejamento'),
      ('estilista_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('linha_definida', '', 'qualquer', 'criacao_planejamento'),
      ('linha_definida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('colecao_preenchida', '', 'qualquer', 'criacao_planejamento'),
      ('colecao_preenchida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('anexo_croqui', '', 'qualquer', 'criacao_planejamento'),
      ('anexo_croqui', '', 'qualquer', 'criacao_desenvolvimento'),
      ('desenho_tecnico_anexado', '', 'qualquer', 'criacao_planejamento'),
      ('desenho_tecnico_anexado', '', 'qualquer', 'criacao_desenvolvimento'),
      ('anexo_modelo', '', 'qualquer', 'criacao_planejamento'),
      ('anexo_modelo', '', 'qualquer', 'criacao_desenvolvimento'),
      ('__sheet_compartilhado', '', 'qualquer', 'criacao_planejamento'),
      ('__sheet_compartilhado', '', 'qualquer', 'criacao_desenvolvimento'),
      ('tecido_planejado', '', 'qualquer', 'criacao_desenvolvimento'),
      ('tecido_com_variante', '', 'qualquer', 'criacao_desenvolvimento'),
      ('aviamento_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('grade_preenchida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('grade_todas_variantes', '', 'qualquer', 'criacao_desenvolvimento'),
      ('cad_preenchido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('modelista_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('piloteiro_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('data_desenho_tecnico', '', 'qualquer', 'criacao_desenvolvimento'),
      ('data_aprovacao', '', 'qualquer', 'criacao_desenvolvimento'),
      ('ficha_medida_anexada', '', 'qualquer', 'criacao_desenvolvimento'),
      ('enviado_cad', '', 'qualquer', 'criacao_desenvolvimento'),
      ('__sheet_dev', '', 'qualquer', 'criacao_desenvolvimento'),
      ('ordem_criacao_enviada', '', 'qualquer', 'criacao_planejamento'),
      ('data_lancamento_preenchida', '', 'qualquer', 'criacao_planejamento'),
      ('__sheet_plan', '', 'qualquer', 'criacao_planejamento'),
      ('lancado', '', 'qualquer', 'criacao_planejamento'),
      ('lancado', '', 'qualquer', 'producao_lancamentos'),
      ('lancado', '', 'ver_qualquer', 'criacao_planejamento'),
      ('preco_venda_preenchido', '', 'todas', 'criacao_planejamento:preco_venda'),
      ('preco_venda_preenchido', '', 'todas', 'criacao_planejamento'),
      ('servico_mo_preenchido', '', 'todas', 'criacao_planejamento'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'criacao_planejamento:custos'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'criacao_desenvolvimento:custos'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'producao_terceirizados:precos'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'dashboard_custos'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'dashboard_comercial'),
      ('servico_aprovado', '', 'qualquer', 'producao_servico_aprovacao'),
      ('servico_mo_decidido', '', 'qualquer', 'producao_servico_aprovacao'),
      ('servico_aprovado', '', 'ver_qualquer', 'criacao_planejamento'),
      ('servico_aprovado', '', 'ver_qualquer', 'criacao_desenvolvimento'),
      ('servico_mo_decidido', '', 'ver_qualquer', 'criacao_planejamento'),
      ('servico_mo_decidido', '', 'ver_qualquer', 'criacao_desenvolvimento'),
      ('peca_teste_aprovada', '', 'qualquer', 'criacao_planejamento:peca_teste'),
      ('enviado_para_pcp', '', 'qualquer', 'producao_explosao'),
      ('separar_enviar_preenchido', '', 'qualquer', 'producao_explosao'),
      ('servico_finalizado', '', 'qualquer', 'producao_terceirizados'),
      ('grade_cortada_lancada', '', 'qualquer', 'producao_terceirizados'),
      ('cq_confirmado', '', 'qualquer', 'producao_cq'),
      ('cq_pos_confirmado', '', 'qualquer', 'producao_cq'),
      ('cq_liberado', '', 'qualquer', 'producao_cq'),
      ('direcionamento_feito', '', 'qualquer', 'producao_direcionamento'),
      ('grade_preenchida', 'revenda', 'qualquer', 'criacao_planejamento'),
      ('grade_preenchida', 'revenda', 'qualquer', 'criacao_desenvolvimento'),
      ('grade_todas_variantes', 'revenda', 'qualquer', 'criacao_planejamento'),
      ('grade_todas_variantes', 'revenda', 'qualquer', 'criacao_desenvolvimento'),
      ('colecao_preenchida', 'sem_otb', 'qualquer', 'criacao_planejamento')
    ) AS v(condicao, variante, perna, pagina)
$function$;

-- ======================================================================================================================================
-- 2) A RPC "quem pode no lugar do usuario"
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.corvo_quem_pode(_modelo_id uuid, _condicoes text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_tenant uuid;
  v_origem text;
  v_revenda boolean;
  v_sem_otb boolean;
  v_cond jsonb;
  -- paginas em que o admin da loja NAO passa pelo bypass (espelho de `ehPaginaSemBypassAdmin`, useAuth.tsx; + o prefixo `integracao:`)
  v_sem_bypass text[] := ARRAY['criacao_planejamento:preco_venda', 'criacao_planejamento:preco_atacado', 'criacao_planejamento:fechar_custo', 'criacao_planejamento:fechar_preco', 'criacao_planejamento:fechar_lacrado', 'integracao', 'exportar_dados'];
  -- a porta do Sheet: quem VE uma destas paginas abre o card (e so a esses a RPC responde)
  v_porta text[] := ARRAY['criacao_planejamento', 'criacao_desenvolvimento'];
  v_chaves text[];
  v_perm jsonb;
  v_k text;
  v_chamador_pode boolean;
  v_chamador_porta boolean;
  v_nomes jsonb;
  v_out jsonb := '{}'::jsonb;
BEGIN
  IF v_uid IS NULL OR _modelo_id IS NULL OR _condicoes IS NULL OR cardinality(_condicoes) = 0 OR cardinality(_condicoes) > 40 THEN
    RETURN '{}'::jsonb;
  END IF;
  v_tenant := public.get_user_tenant_id();
  -- o modelo tem de ser da loja do chamador (sem erro: modelo de outra loja e inexistente dao a MESMA resposta)
  SELECT m.origem INTO v_origem FROM public.modelos m WHERE m.id = _modelo_id AND m.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN '{}'::jsonb;
  END IF;
  -- o chamador tem de ser usuario ATIVO da loja (inativo nao recebe nomes)
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_uid AND u.tenant_id = v_tenant AND coalesce(u.ativo, true)) THEN
    RETURN '{}'::jsonb;
  END IF;
  -- o contexto vem do servidor: a origem SALVA do modelo e o modulo OTB da loja (nunca do cliente)
  v_revenda := (v_origem = 'revenda');
  v_sem_otb := NOT public._tenant_modulo_ligado(v_tenant, 'otb');
  -- a pendencia vem do core do kanban (a mesma conta do quadro); nada e recalculado aqui
  v_cond := public._avaliar_condicoes_kanban_core(v_tenant, ARRAY[_modelo_id]) -> _modelo_id::text;
  -- as chaves pedidas: distintas, na ordem de chegada, so as que o mapa conhece (desconhecida = ignorada) e que estao PENDENTES: condicao do catalogo
  -- so se vale `false` no core (ausente/true = nao pendente); pseudo-chave "__": sem pendencia propria
  SELECT coalesce(array_agg(x.chave ORDER BY x.ordem), '{}'::text[]) INTO v_chaves
    FROM (SELECT t.chave, min(t.ordem) AS ordem FROM unnest(_condicoes) WITH ORDINALITY AS t(chave, ordem) WHERE t.chave IS NOT NULL GROUP BY t.chave) x
   WHERE EXISTS (SELECT 1 FROM public._corvo_mapa_permissao() mp WHERE mp.condicao = x.chave)
     AND (left(x.chave, 2) = '__' OR NOT coalesce((v_cond ->> x.chave)::boolean, true));
  IF cardinality(v_chaves) = 0 THEN
    RETURN '{}'::jsonb;
  END IF;
  -- a permissao efetiva (`_perm_efetiva`) de cada usuario ATIVO da loja, lida UMA vez por chamada e nao a cada chave x usuario x pagina:
  -- { "<id do usuario>": { "<pagina>": [pode_ver, pode_editar] } }, so com as paginas do mapa (e a porta); `bool_or` por pagina = o `EXISTS` de antes
  SELECT coalesce(jsonb_object_agg(u.id::text, pu.perms), '{}'::jsonb) INTO v_perm
    FROM public.users u
   CROSS JOIN LATERAL (
     SELECT coalesce(jsonb_object_agg(e.pagina, jsonb_build_array(e.ver, e.editar)), '{}'::jsonb) AS perms
       FROM (SELECT p.pagina, bool_or(p.pode_ver) AS ver, bool_or(p.pode_editar) AS editar
               FROM public._perm_efetiva(u.id) p
              WHERE p.pagina = ANY (v_porta) OR p.pagina IN (SELECT mp.pagina FROM public._corvo_mapa_permissao() mp)
              GROUP BY p.pagina) e
   ) pu
   WHERE u.tenant_id = v_tenant AND coalesce(u.ativo, true);
  FOREACH v_k IN ARRAY v_chaves LOOP
    WITH base AS (
      SELECT mp.variante, mp.perna, mp.pagina FROM public._corvo_mapa_permissao() mp WHERE mp.condicao = v_k
    ), ativa AS (
      -- a variante do contexto (revenda vence sem_otb; nenhuma ativa = a regra de sempre, '')
      SELECT b.variante FROM base b
       WHERE b.variante = '' OR (b.variante = 'revenda' AND v_revenda) OR (b.variante = 'sem_otb' AND v_sem_otb)
       ORDER BY CASE b.variante WHEN 'revenda' THEN 1 WHEN 'sem_otb' THEN 2 ELSE 3 END
       LIMIT 1
    ), regra AS (
      SELECT 'item'::text AS grupo, b.perna, b.pagina FROM base b WHERE b.variante = (SELECT a.variante FROM ativa a)
      UNION ALL
      SELECT 'porta'::text, 'ver_qualquer'::text, pp FROM unnest(v_porta) AS pp
    ), usuarios AS (
      -- os candidatos (ativos da loja; o chamador e um deles, ja checado ativo) e o proprio chamador (para decidir se ele ja pode)
      SELECT u.id, btrim(u.nome) AS nome, (u.id = v_uid) AS eh_chamador,
             EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = u.id AND r.role = 'super_admin') AS eh_super,
             EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = u.id AND r.role IN ('admin', 'tenant_admin')) AS eh_admin
        FROM public.users u
       WHERE u.tenant_id = v_tenant AND coalesce(u.ativo, true)
    ), pode AS (
      -- UM predicado para todo mundo: o item vale quando TODAS as pernas valem (qualquer/ver_qualquer = alguma pagina; todas = todas as paginas)
      SELECT us.id, us.nome, us.eh_chamador, us.eh_super, pd.item, pd.porta
        FROM usuarios us
       CROSS JOIN LATERAL (
         SELECT coalesce(bool_and(g.ok) FILTER (WHERE g.grupo = 'item'), false) AS item,
                coalesce(bool_and(g.ok) FILTER (WHERE g.grupo = 'porta'), false) AS porta
           FROM (SELECT r.grupo, r.perna,
                        CASE WHEN r.perna = 'todas' THEN bool_and(c.ok) ELSE bool_or(c.ok) END AS ok
                   FROM regra r
                  CROSS JOIN LATERAL (
                    SELECT (us.eh_super
                            OR (us.eh_admin AND NOT (r.pagina = ANY (v_sem_bypass) OR r.pagina LIKE 'integracao:%'))
                            OR coalesce((v_perm -> us.id::text -> r.pagina ->> (CASE WHEN r.perna = 'ver_qualquer' THEN 0 ELSE 1 END))::boolean, false)) AS ok
                  ) c
                  GROUP BY r.grupo, r.perna) g
       ) pd
    )
    SELECT coalesce(bool_or(p.item) FILTER (WHERE p.eh_chamador), false),
           coalesce(bool_and(p.porta) FILTER (WHERE p.eh_chamador), false),
           coalesce((SELECT jsonb_agg(n.nome ORDER BY lower(n.nome), n.nome)
                       FROM (SELECT DISTINCT ON (lower(q.nome)) q.nome
                               FROM pode q
                              WHERE q.item AND NOT q.eh_chamador AND NOT q.eh_super AND q.nome <> ''
                              ORDER BY lower(q.nome), q.nome, q.id
                              LIMIT 3) n), '[]'::jsonb)
      INTO v_chamador_pode, v_chamador_porta, v_nomes
      FROM pode p;
    -- so quem abre o Sheet e AINDA NAO pode o item recebe a lista (quem pode nunca enumera ninguem)
    IF v_chamador_porta AND NOT v_chamador_pode THEN
      v_out := v_out || jsonb_build_object(v_k, v_nomes);
    END IF;
  END LOOP;
  RETURN v_out;
END
$function$;

-- ======================================================================================================================================
-- 3) ACL: a RPC para authenticated/service_role (nunca anon/PUBLIC); o mapa so a RPC le
-- ======================================================================================================================================
REVOKE EXECUTE ON FUNCTION public._corvo_mapa_permissao() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.corvo_quem_pode(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.corvo_quem_pode(uuid, text[]) TO authenticated, service_role;

-- ======================================================================================================================================
-- 4) POS-CONDICOES: md5 DEPOIS das 2, 1 assinatura por nome, atributos, ACL
-- ======================================================================================================================================
DO $pos$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._corvo_mapa_permissao()')));
  IF v IS DISTINCT FROM '1e5541f044a4a447f1e35181aeb24ffc' THEN
    RAISE EXCEPTION 'corvo380_pos: public._corvo_mapa_permissao() nao ficou no DEPOIS esperado (1e5541f044a4a447f1e35181aeb24ffc): md5 %', v USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.corvo_quem_pode(uuid,text[])')));
  IF v IS DISTINCT FROM 'fe75eb901bdd76bef069b2adc8a15177' THEN
    RAISE EXCEPTION 'corvo380_pos: public.corvo_quem_pode(uuid,text[]) nao ficou no DEPOIS esperado (fe75eb901bdd76bef069b2adc8a15177): md5 %', v USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_corvo_mapa_permissao', 'corvo_quem_pode')) <> 2 THEN
    RAISE EXCEPTION 'corvo380_pos: sobrecarga inesperada das funcoes' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.corvo_quem_pode(uuid,text[])') AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=public'])
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._corvo_mapa_permissao()') AND p.provolatile = 'i' AND p.proconfig = ARRAY['search_path=public']) THEN
    RAISE EXCEPTION 'corvo380_pos: atributos das funcoes (DEFINER/volatilidade/search_path) fora do esperado' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege('authenticated', to_regprocedure('public.corvo_quem_pode(uuid,text[])'), 'EXECUTE')
     OR NOT has_function_privilege('service_role', to_regprocedure('public.corvo_quem_pode(uuid,text[])'), 'EXECUTE')
     OR has_function_privilege('anon', to_regprocedure('public.corvo_quem_pode(uuid,text[])'), 'EXECUTE')
     OR has_function_privilege('authenticated', to_regprocedure('public._corvo_mapa_permissao()'), 'EXECUTE')
     OR has_function_privilege('anon', to_regprocedure('public._corvo_mapa_permissao()'), 'EXECUTE') THEN
    RAISE EXCEPTION 'corvo380_pos: ACL das funcoes fora do esperado' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              WHERE p.oid IN (to_regprocedure('public._corvo_mapa_permissao()'), to_regprocedure('public.corvo_quem_pode(uuid,text[])')) AND a.grantee = 0) THEN
    RAISE EXCEPTION 'corvo380_pos: PUBLIC com EXECUTE em uma das funcoes' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
