-- Inverso da 20261231650000_auditoria_leitura (Auditoria global, Task 4): devolve o historico_modelo(uuid) ao texto de ANTES (o da 20261231120000) e apaga as 21 funcoes de leitura. A extensao
-- pg_trgm FICA (o indice da 660000 depende dela; o inverso dos indices e o _down_drop da 660000, que sai ANTES deste). Guarda: cada funcao ou nao existe ou esta no texto DEPOIS (md5);
-- historico_modelo(uuid) esta no ANTES ou no DEPOIS (ausente = nada a devolver); texto desconhecido = P0001 `audg650_down_texto`, NADA muda.
-- Volta LIFO: SITE -> 20261231660000_down_drop (se foi aplicada) -> ESTE -> (depois) 20261231120000_down. Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._auditoria_area(text)', 'e961103cf0f1f5c2ca0adcad6880dca4', '_auditoria_area'),
      ('public._auditoria_campo_sensivel(text,text)', 'c6d0f759294b4f8e1aed5e37c7250587', '_auditoria_campo_sensivel'),
      ('public._auditoria_sem_valor(text)', 'be87516a15b32f29fb8982f89462f8cb', '_auditoria_sem_valor'),
      ('public._auditoria_numjson_ok(text,text)', '174c19ff1ae94ea7658a40e10e1eac09', '_auditoria_numjson_ok'),
      ('public._auditoria_dados_mascarados(text,jsonb,integer)', '178a44acc89ac8fa82e41a2b1d8ea017', '_auditoria_dados_mascarados'),
      ('public._auditoria_rotulo_ef(text,text)', '1b7467e4f96ba1ab45b4db1f10dff00d', '_auditoria_rotulo_ef'),
      ('public._auditoria_descricao_segura(text,text,text,text)', '200b6e979a9117e1a2d8d70d266eb9ac', '_auditoria_descricao_segura'),
      ('public._auditoria_origem_ef(text,uuid)', '82c514c73786cc117e91f0d64434e027', '_auditoria_origem_ef'),
      ('public._auditoria_pessoa_nome(uuid,text,text,text,text)', 'b17a9580cfcf02b8d059a731287f92bb', '_auditoria_pessoa_nome'),
      ('public._auditoria_chave(uuid,timestamp with time zone,uuid,text,uuid)', '076e8caa0deb7ed4d527893ef811c0bf', '_auditoria_chave'),
      ('public._auditoria_verbo_ef(text,text,text,jsonb)', '8ad42d761e8daf02791b8a3bf6d21506', '_auditoria_verbo_ef'),
      ('public._auditoria_verbo_grupo(text[])', 'dd93846507b7eb4bd4ae2020a1bbeb2e', '_auditoria_verbo_grupo'),
      ('public._auditoria_busca_modelos(text,boolean,uuid,uuid)', 'c0cdca5648f3657097f64422b1182c26', '_auditoria_busca_modelos'),
      ('public._auditoria_pode_loja()', '58cb0d3d4a38dc2cf3548a1d72d75811', '_auditoria_pode_loja'),
      ('public._auditoria_where(jsonb,boolean,uuid,boolean)', 'f34d5f361e5ba5798f4d8d0381079872', '_auditoria_where'),
      ('public._auditoria_sql_chaves(text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,integer)', 'dd18aed86c4ea3ef86645d3a19228e9a', '_auditoria_sql_chaves'),
      ('public._auditoria_sql_linhas(text,text[],timestamp with time zone,timestamp with time zone,boolean,integer)', '328513ff0eb4b4afef848a2c4bf0e6a3', '_auditoria_sql_linhas'),
      ('public.auditoria_listar(jsonb,jsonb,integer)', '67306c6e65933479a6b64829f869e43f', 'auditoria_listar'),
      ('public.auditoria_pessoas(uuid)', '996d490cefbf8243ef0869a850033e70', 'auditoria_pessoas'),
      ('public.auditoria_falhas_listar(integer,uuid)', 'ab5c2139c88b80e1aee8c7a599f2a03d', 'auditoria_falhas_listar'),
      ('public.auditoria_registrar_exportacao(jsonb,integer)', 'cf2f5a19f61b4a135eb6eb6223c2b252', 'auditoria_registrar_exportacao')
    ) AS x(sig, depois, nome) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v <> r.depois THEN
        RAISE EXCEPTION 'audg650_down_texto: % esta com texto desconhecido (md5 %) - nada foi mudado', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  IF to_regprocedure('public.historico_modelo(uuid)') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.historico_modelo(uuid)')));
    IF v NOT IN ('dc0828e89f5c166a0802b6d36ca60523', '0068c1b72c42582d297ceed3b0791a5f') THEN
      RAISE EXCEPTION 'audg650_down_texto: historico_modelo(uuid) esta com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

DO $hist$
BEGIN
  IF to_regprocedure('public.historico_modelo(uuid)') IS NOT NULL THEN
    EXECUTE $texto$CREATE OR REPLACE FUNCTION public.historico_modelo(_modelo_id uuid)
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
END $function$$texto$;
  END IF;
END
$hist$;

DROP FUNCTION IF EXISTS public.auditoria_registrar_exportacao(jsonb,integer);
DROP FUNCTION IF EXISTS public.auditoria_falhas_listar(integer,uuid);
DROP FUNCTION IF EXISTS public.auditoria_pessoas(uuid);
DROP FUNCTION IF EXISTS public.auditoria_listar(jsonb,jsonb,integer);
DROP FUNCTION IF EXISTS public._auditoria_sql_linhas(text,text[],timestamp with time zone,timestamp with time zone,boolean,integer);
DROP FUNCTION IF EXISTS public._auditoria_sql_chaves(text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,integer);
DROP FUNCTION IF EXISTS public._auditoria_where(jsonb,boolean,uuid,boolean);
DROP FUNCTION IF EXISTS public._auditoria_pode_loja();
DROP FUNCTION IF EXISTS public._auditoria_busca_modelos(text,boolean,uuid,uuid);
DROP FUNCTION IF EXISTS public._auditoria_verbo_grupo(text[]);
DROP FUNCTION IF EXISTS public._auditoria_verbo_ef(text,text,text,jsonb);
DROP FUNCTION IF EXISTS public._auditoria_chave(uuid,timestamp with time zone,uuid,text,uuid);
DROP FUNCTION IF EXISTS public._auditoria_pessoa_nome(uuid,text,text,text,text);
DROP FUNCTION IF EXISTS public._auditoria_origem_ef(text,uuid);
DROP FUNCTION IF EXISTS public._auditoria_descricao_segura(text,text,text,text);
DROP FUNCTION IF EXISTS public._auditoria_rotulo_ef(text,text);
DROP FUNCTION IF EXISTS public._auditoria_dados_mascarados(text,jsonb,integer);
DROP FUNCTION IF EXISTS public._auditoria_numjson_ok(text,text);
DROP FUNCTION IF EXISTS public._auditoria_sem_valor(text);
DROP FUNCTION IF EXISTS public._auditoria_campo_sensivel(text,text);
DROP FUNCTION IF EXISTS public._auditoria_area(text);

DO $pos$
BEGIN
  IF to_regprocedure('public.historico_modelo(uuid)') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public.historico_modelo(uuid)'))) <> 'dc0828e89f5c166a0802b6d36ca60523' THEN
    RAISE EXCEPTION 'audg650_down_pos: historico_modelo(uuid) nao voltou ao texto de antes' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('_auditoria_area', '_auditoria_campo_sensivel', '_auditoria_sem_valor', '_auditoria_numjson_ok', '_auditoria_dados_mascarados', '_auditoria_rotulo_ef', '_auditoria_descricao_segura', '_auditoria_origem_ef', '_auditoria_pessoa_nome', '_auditoria_chave', '_auditoria_verbo_ef', '_auditoria_verbo_grupo', '_auditoria_busca_modelos', '_auditoria_pode_loja', '_auditoria_where', '_auditoria_sql_chaves', '_auditoria_sql_linhas', 'auditoria_listar', 'auditoria_pessoas', 'auditoria_falhas_listar', 'auditoria_registrar_exportacao')) THEN
    RAISE EXCEPTION 'audg650_down_pos: sobrou funcao da 650000' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
