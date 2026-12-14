-- Historico do Planejamento > QUEM moveu o card (lote do 61o, T4 - BANCO). Origem: recon 12/dez secoes 3.2 e 3.6 A (opcao RPC-only, sem DDL).
-- GERADO por .superpowers/sdd/2026-12-14-exportar-lupa-copiar-historico/mig/gen_historico.py (troca de texto EXATA sobre o vivo; nunca editar a mao).
--
-- O PROBLEMA: o Historico mostra "Manual" no lugar de QUEM moveu o card. A tabela modelo_kanban_historico nao tem usuario, mas TODA mudanca de coluna e tambem
-- um UPDATE em `modelos`, e o fn_audit (trg audit_modelos) grava, no MESMO instante (mesma transacao => now() igual), um "Editou Modelo" com user_nome e
-- dados ? 'status_desenvolvimento': o GEMEO. Medido na copia (14/dez): 3.018 movimentos, 3.016 com gemeo, 3.011 com usuario, 0 gemeo duplo, 1 origem <> manual.
--
-- O QUE MUDA (so CREATE OR REPLACE de public.historico_modelo(uuid); mesma assinatura, DEFINER, STABLE, search_path=public, ACL; o SHAPE do evento (6 chaves:
-- tipo, entidade, acao, quem, quando, dados) NAO muda - a tela atual segue funcionando, ja le `quem`; nenhum dado, tabela, indice, gatilho ou policy):
--   1) ETAPA: `quem` = user_nome do GEMEO (audit_log com tenant_id = loja do modelo, tabela 'modelos', registro_id = o modelo, created_at = entrou_at e
--      dados ? 'status_desenvolvimento'), por LEFT JOIN LATERAL ... ORDER BY a.id LIMIT 1 (deterministico; nunca multiplica linhas; sem gemeo = NULL, como as 2 de
--      junho de antes do audit_log). Retroativo para todo o historico. Origem auto/config/restauracao tambem recebe (auth.uid() = quem disparou).
--   2) AUDIT, o "Editou Modelo" gemeo: perde a chave status_desenvolvimento de `dados` (o movimento ja a mostra, agora com o autor) e e OMITIDO quando nao sobra
--      nenhuma chave fora da LISTA FIXA v_ruido = {status_desenvolvimento, tenant_id, rev, ref_auto, created_at, updated_at} (= CAMPOS_OCULTOS de
--      src/lib/audit-legivel.ts + status_desenvolvimento + as 2 colunas de sistema; anti-drift tests/unit/historico-ruido-antidrift.test.ts). SEM regra de sufixo
--      `_at`: campo de negocio terminado em `_at` (ex.: modelos.ordem_criacao_enviada_at, quando a Ordem de Criacao foi enviada) MANTEM o evento - nenhum registro
--      de auditoria some por causa de um campo de negocio (a tela segue escondendo `*_at` na exibicao; so o evento nao some). Gemeo com OUTROS campos fica (sem a
--      chave do status). So o gemeo (EXISTS de uma etapa do MESMO modelo e loja no mesmo instante) e tocado: evento so-ruido sem etapa no instante continua aparecendo.
--   Nada em dobro: o gemeo entra na RPC por EXISTS (nunca JOIN) e o autor por LATERAL LIMIT 1 - 2 etapas no mesmo instante (lote) recebem o mesmo autor.
--   Quem chama hoje: src/hooks/useHistoricoModelo.ts (supabase.rpc("historico_modelo")), unico chamador; nenhuma funcao de banco cita historico_modelo. As funcoes que
--   leem a TABELA modelo_kanban_historico (_dashboard_leadtime_core, _dashboard_leadtime_itens_core, fn_kanban_historico, kanban_*) NAO sao tocadas.
--
-- DEPLOY: banco ANTES do site (a tela nova - rotulo da coluna, filtros - e do T12 do lote). Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS: SO catalogo (1 CREATE OR REPLACE FUNCTION). Nenhuma trava de tabela de public, nada em auth/storage/realtime; nenhum indice novo. DESEMPENHO (medido na
-- copia, EXPLAIN ANALYZE, card de 26 etapas/110 eventos: ~1,4 ms no ramo etapa e ~1,2 ms no ramo audit; sintetico de 2.000 etapas + 6.000 eventos: ~24 ms, igual ao de
-- antes): o lateral do autor usa idx_audit_tenant_created (tenant_id, created_at = instante exato - o planejador o prefere ao idx_audit_log_registro), o ramo
-- audit segue em idx_audit_log_registro e o EXISTS do gemeo usa idx_mkh_modelo - os tres ja existem. lock_timeout 1500ms: 55P03 ou 40P01 = nada mudou, rodar de novo.
-- Qualquer hora. Idempotente: a guarda aceita a funcao no ANTES ou no DEPOIS; qualquer outro texto = P0001 hq_dep e nada muda.
-- SITE VELHO x BANCO NOVO e inofensivo: o shape nao muda e a tela atual ja imprime `quem` quando vem preenchido (etapa passa a mostrar o nome em vez de "Manual").
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public.historico_modelo(uuid)
--     ANTES  0962a09b32b7ae16c4cc060c11863173   (= o texto da migration 20261121100000_f5_historico_audit, linhas 1119-1170; igual na copia local e em producao pos-60o)
--     DEPOIS dc0828e89f5c166a0802b6d36ca60523
-- ====================================================================================
-- Volta (LIFO): SITE -> supabase/rollback/20261231120000_historico_quem_moveu_down.sql (devolve o texto 0962a09b) - e o PRIMEIRO _down da volta do lote do 61o.
-- supabase/rollback/20261121100000_f5_historico_audit_down.sql (linha 5) faz DROP FUNCTION IF EXISTS public.historico_modelo(uuid) SEM guarda de md5: NAO recusa
-- com esta migration viva - so a ordem LIFO protege (esta volta ANTES dele). Nenhum dado gravado volta ou se perde (so catalogo).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

-- ======================================================================================================================================
-- 0) GUARDA: a funcao no texto de ANTES ou de DEPOIS (qualquer outro texto = outra frente mexeu)
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public.historico_modelo(uuid)')));
  IF v IS NULL OR v NOT IN ('0962a09b32b7ae16c4cc060c11863173', 'dc0828e89f5c166a0802b6d36ca60523') THEN
    RAISE EXCEPTION 'hq_dep: public.historico_modelo(uuid) com texto inesperado (md5 %) - outra frente mexeu; gere de novo', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) A FUNCAO (texto DEPOIS; assinatura, DEFINER, STABLE, search_path e ACL preservados pelo CREATE OR REPLACE)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.historico_modelo(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_ids uuid[];
  v_res jsonb;
  -- [historico quem moveu, 14/dez] RUIDO tecnico: chaves de `dados` que NAO contam como alteracao num "Editou Modelo" GEMEO de um movimento de etapa.
  -- LISTA FIXA (sem sufixo): CAMPOS_OCULTOS (src/lib/audit-legivel.ts: tenant_id, rev, ref_auto) + status_desenvolvimento (o proprio movimento ja o mostra) +
  -- created_at e updated_at (colunas de sistema). Campo de negocio terminado em _at (ex.: ordem_criacao_enviada_at) NAO e ruido: nenhum registro some por causa dele.
  -- A tela continua escondendo *_at na EXIBICAO (ehCampoOculto); aqui so decide se o EVENTO some. Anti-drift: tests/unit/historico-ruido-antidrift.test.ts.
  v_ruido constant text[] := ARRAY['status_desenvolvimento', 'tenant_id', 'rev', 'ref_auto', 'created_at', 'updated_at'];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado' USING ERRCODE = '42501';
  END IF;

  -- Posse: o modelo e da loja ativa do usuario (ou super admin). Sem oraculo: inexistente e de outra loja dao o MESMO erro.
  SELECT m.tenant_id INTO v_tenant
    FROM public.modelos m
   WHERE m.id = _modelo_id
     AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin());
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;

  -- Grafo do modelo (todos os ids em que o audit_log pode ter gravado registro_id para este produto).
  SELECT array_agg(DISTINCT x.id) INTO v_ids FROM (
    SELECT _modelo_id AS id
    UNION ALL SELECT c.id FROM public.cad c WHERE c.modelo_id = _modelo_id
    UNION ALL SELECT q.id FROM public.controle_qualidade q JOIN public.cad c ON c.id = q.cad_id WHERE c.modelo_id = _modelo_id
    UNION ALL SELECT t.id FROM public.producao_terceirizados t JOIN public.cad c ON c.id = t.cad_id WHERE c.modelo_id = _modelo_id
    UNION ALL SELECT o.id FROM public.producao_oficina o JOIN public.cad c ON c.id = o.cad_id WHERE c.modelo_id = _modelo_id
    UNION ALL SELECT d.id FROM public.direcionamento d JOIN public.cad c ON c.id = d.cad_id WHERE c.modelo_id = _modelo_id
    UNION ALL SELECT dl.id FROM public.direcionamento_lojas dl JOIN public.cad c ON c.id = dl.cad_id WHERE c.modelo_id = _modelo_id
    UNION ALL SELECT l.id FROM public.lancamentos l WHERE l.modelo_id = _modelo_id
    UNION ALL SELECT s.id FROM public.plan_tecido_slots s WHERE s.modelo_id = _modelo_id
    UNION ALL SELECT pa.id FROM public.produtos_acabados pa WHERE pa.modelo_id = _modelo_id
    UNION ALL SELECT pi.id FROM public.produtos_importados pi WHERE pi.modelo_id = _modelo_id
    UNION ALL SELECT oi.oc_tecido_id
                FROM public.modelo_tecido_oc_links k
                JOIN public.ocs_tecido_itens oi ON oi.id = k.oc_tecido_item_id
               WHERE k.modelo_id = _modelo_id
  ) x WHERE x.id IS NOT NULL;

  SELECT COALESCE(jsonb_agg(e.ev ORDER BY e.quando DESC, e.ord), '[]'::jsonb) INTO v_res FROM (
    SELECT a.created_at AS quando, 'a' || a.id::text AS ord,
           jsonb_build_object('tipo', 'audit', 'entidade', a.entidade, 'acao', a.acao, 'quem', a.user_nome,
                              'quando', a.created_at, 'dados', CASE WHEN gm.gemeo IS TRUE THEN a.dados - 'status_desenvolvimento' ELSE a.dados END) AS ev
      FROM public.audit_log a
     -- GEMEO = o "Editou Modelo" que o fn_audit grava no MESMO instante do movimento de etapa deste modelo (mesma txn => now() igual). So existe como
     -- EXISTS (nunca JOIN): 2 etapas no mesmo instante (lote) nao multiplicam linhas. `IS TRUE` abaixo: dados NULL (3.161 na copia) = nao e gemeo.
     CROSS JOIN LATERAL (
       SELECT (a.tabela = 'modelos' AND a.dados ? 'status_desenvolvimento'
               AND EXISTS (SELECT 1 FROM public.modelo_kanban_historico h2
                            WHERE h2.modelo_id = _modelo_id AND h2.tenant_id = v_tenant AND h2.entrou_at = a.created_at)) AS gemeo
     ) gm
     WHERE a.registro_id = ANY (v_ids) AND a.tenant_id = v_tenant
       -- o gemeo some SE nao sobra chave fora da lista fixa do ruido (v_ruido): era so a duplicata do movimento. Qualquer outra chave (inclusive *_at de negocio)
       -- MANTEM o evento. CASE = avaliacao preguicosa: so o gemeo olha as chaves.
       AND NOT (CASE WHEN gm.gemeo IS TRUE
                     THEN NOT EXISTS (SELECT 1 FROM jsonb_object_keys(a.dados) k WHERE NOT (k = ANY (v_ruido)))
                     ELSE false END)
    UNION ALL
    SELECT h.entrou_at, 'k' || h.id::text,
           jsonb_build_object('tipo', 'etapa', 'entidade', 'Etapa', 'acao', 'mover', 'quem', g.user_nome,
                              'quando', h.entrou_at, 'dados', jsonb_build_object('status', h.status, 'origem', h.origem))
      FROM public.modelo_kanban_historico h
      -- QUEM moveu = user_nome do evento GEMEO no audit_log (tabela modelos, mesmo registro/loja/instante, com status_desenvolvimento). ORDER BY a.id LIMIT 1 =
      -- escolha deterministica se houver mais de um gemeo (nunca multiplica linhas); sem gemeo (movimentos de antes do audit_log) = NULL. Indice: o planejador usa
      -- idx_audit_tenant_created (tenant_id, created_at = instante exato) ou idx_audit_log_registro - ambos ja existem (medido com EXPLAIN ANALYZE na copia).
      LEFT JOIN LATERAL (
        SELECT a.user_nome
          FROM public.audit_log a
         WHERE a.tenant_id = v_tenant AND a.tabela = 'modelos' AND a.registro_id = h.modelo_id
           AND a.created_at = h.entrou_at AND a.dados ? 'status_desenvolvimento'
         ORDER BY a.id
         LIMIT 1
      ) g ON true
     WHERE h.modelo_id = _modelo_id AND h.tenant_id = v_tenant
  ) e;

  RETURN v_res;
END $function$;

-- ======================================================================================================================================
-- 2) POS-CONDICOES
-- ======================================================================================================================================
DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.historico_modelo(uuid)'))) IS DISTINCT FROM 'dc0828e89f5c166a0802b6d36ca60523' THEN
    RAISE EXCEPTION 'hq_pos: public.historico_modelo(uuid) nao ficou no DEPOIS esperado (dc0828e89f5c166a0802b6d36ca60523)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.historico_modelo(uuid)') AND coalesce(p.proacl::text, '') = '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
                    AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype = 'jsonb'::regtype) THEN
    RAISE EXCEPTION 'hq_pos: ACL/atributos de public.historico_modelo(uuid) mudaram' USING ERRCODE = 'P0001';
  END IF;
  -- o CREATE OR REPLACE tem de ter trocado a MESMA funcao (nenhuma sobrecarga nova)
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'historico_modelo') <> 1 THEN
    RAISE EXCEPTION 'hq_pos: historico_modelo com mais de uma assinatura' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.historico_modelo(uuid)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.historico_modelo(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.historico_modelo(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'hq_pos: EXECUTE de public.historico_modelo(uuid) fora do esperado (authenticated e service_role, nunca anon)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
