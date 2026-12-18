-- EXPLOSAO: linha vazia existe, o ENVIO sem conferencia e BLOQUEADO e o Salvar entra na Auditoria (pedido do dono 18/dez/2026, Deploy A3, decisoes E1-E4; spec 12.4).
-- NULL em cad_aviamentos.quantidade_separar / cad_etiquetas.quantidade_enviar = "ninguem conferiu"; 0 = "conferi e nao vai". Sem DDL e sem backfill: hoje nao ha NULL nessas colunas.
-- O QUE FAZ (nenhum dado muda; nenhuma linha NULL nasce AINDA: a chave _explosao_semente_vazia() nasce false e so a 450000 a liga, DEPOIS do site):
--   1) _salvar_explosao_aviamento_separar_core / _salvar_explosao_etiqueta_enviar_core: aceitam vazio. Aviamento por GRUPO (aviamento x variante): vazio = todas as linhas NULL;
--      numero (inclusive 0) = cheio na 1a linha (menor numero) e 0 nas demais. So escrevem o que muda (IS DISTINCT FROM: nao sobe o rev nem o estoque_mov_log a toa).
--      Item SEM "fmt" = aba velha: vazio -> NAO mexe; numero em grupo/linha vazia -> P0001 explosao_versao_antiga (a aba velha nunca transforma vazio em numero); numero em
--      linha que ja tem numero -> grava como hoje. Chave de quantidade AUSENTE = nao mexe (antes valia 0).
--   2) _explosao_exige_conferencia(cad): P0001 explosao_sem_conferencia: aviamentos=N insumos=M (DETAIL = os ids). Insumo com enviar_por_tamanho preenchido nao conta como vazio.
--   3) salvar_explosao(_enviar := true) e baixar_estoque_tecido_corte chamam o portao ANTES da baixa (a txn inteira volta: nada grava, nada baixa, cad.enviado_corte continua false).
--      _baixar_estoque_tecido_corte_core NAO muda (pinado): o bloqueio fica nos 2 embrulhos (o anti-drift do teste lista quem chama o core).
--      baixar_estoque_tecido_corte ganha a checagem de loja ANTES do portao (CAD de outra loja = 'Sem permissao para este CAD', sem dizer quais linhas faltam).
--   4) Auditoria: salvar_explosao grava 1 evento (entidade 'Explosao', tabela cad, autor = quem salvou, de/para por linha; vazio = null) quando o Salvar muda algum "a separar/a enviar".
--      Dentro de BEGIN...EXCEPTION: a auditoria nunca derruba o Salvar. _explosao_foto(cad) = a foto antes/depois.
--   5) 3 funcoes NOVAS (EXECUTE revogado de PUBLIC/anon/authenticated, inv. 9): _explosao_semente_vazia() (a chave, false), _explosao_exige_conferencia(uuid), _explosao_foto(uuid).
-- TRAVA: so catalogo (CREATE OR REPLACE FUNCTION); nenhuma tabela e travada. Qualquer hora; idempotente (aceita o ANTES ou o DEPOIS de cada funcao).
-- GUARDA lossg420_fn (P0001, nada muda): funcao com texto inesperado (outra frente mexeu) ou helper existente com texto diferente do DEPOIS (ex.: a 450000 ja ligou a chave: desfaca-a antes).
-- DEPLOY: banco ANTES do site (site novo + banco velho: o banco velho grava null como 0). Ordem da frente: 400000 -> 410000 -> 420000 -> 430000 -> 440000 -> SITE -> 450000.
-- VOLTA: supabase/rollback/20261231420000_explosao_conferencia_down.sql (devolve o texto de ANTES das 4 funcoes; os 3 helpers FICAM, inertes) e, depois e opcional,
--   supabase/rollback/20261231420000_explosao_conferencia_down_drop.sql (GUC app.confirmo_apagar_explosao_conferencia='sim'; recusa enquanto outra funcao citar um dos 3 helpers: desfaca a 430000 antes).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._salvar_explosao_aviamento_separar_core(uuid,jsonb)
--     ANTES  8a80a182942dc55f5bdf46de7aa759a0
--     DEPOIS 45552a29b1fa999d3c2f0f9693928b5d
--   public._salvar_explosao_etiqueta_enviar_core(uuid,jsonb)
--     ANTES  3eae6b9b7ef286e1eef9956895b1dd25
--     DEPOIS efbd6567dff7f7d503bb1b0faa84aa45
--   public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)
--     ANTES  c64e79a7bb2fb8aafcf7e297fafa4940
--     DEPOIS 0cb565695bea6617359b20c04973fe1f
--   public.baixar_estoque_tecido_corte(uuid,integer)
--     ANTES  599d3e6fee1c6876aefdbec6777fbc4b
--     DEPOIS 0cefd720b078145dacf6b47c4701d2a9
-- Funcoes NOVAS (md5 DEPOIS; a guarda aceita ausente ou este texto, nunca outro):
--   public._explosao_semente_vazia()
--     NOVA   DEPOIS c8ef4d938824285d432d758bc9187618
--   public._explosao_exige_conferencia(uuid)
--     NOVA   DEPOIS 70222ae64c9b27e090ddc01c9c5116ef
--   public._explosao_foto(uuid)
--     NOVA   DEPOIS 52f69902910b991d225a346997f8cfb1
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  i int := 0;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_explosao_aviamento_separar_core(uuid,jsonb)', '8a80a182942dc55f5bdf46de7aa759a0', '45552a29b1fa999d3c2f0f9693928b5d'),
      ('public._salvar_explosao_etiqueta_enviar_core(uuid,jsonb)', '3eae6b9b7ef286e1eef9956895b1dd25', 'efbd6567dff7f7d503bb1b0faa84aa45'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'c64e79a7bb2fb8aafcf7e297fafa4940', '0cb565695bea6617359b20c04973fe1f'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '599d3e6fee1c6876aefdbec6777fbc4b', '0cefd720b078145dacf6b47c4701d2a9')
    ) AS t(sig, antes, depois)
  LOOP
    i := i + 1;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'lossg420_fn: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    PERFORM set_config('app.lossg420_antes_' || i, (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)), true);
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._explosao_semente_vazia()', 'c8ef4d938824285d432d758bc9187618'),
      ('public._explosao_exige_conferencia(uuid)', '70222ae64c9b27e090ddc01c9c5116ef'),
      ('public._explosao_foto(uuid)', '52f69902910b991d225a346997f8cfb1')
    ) AS t(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'lossg420_fn: % ja existe com outro texto (md5 %) - a chave/os helpers foram mexidos por cima; desfaca a frente seguinte antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- 3 funcoes NOVAS (texto canonico do catalogo)
CREATE OR REPLACE FUNCTION public._explosao_semente_vazia()
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$ SELECT false $function$;

CREATE OR REPLACE FUNCTION public._explosao_exige_conferencia(_cad_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE v_avi jsonb; v_etq jsonb;
BEGIN
  -- Aviamento: o GRUPO (aviamento x variante) e vazio so se TODAS as linhas do CAD estao NULL (o 0 estrutural das demais linhas do par nao conta).
  SELECT jsonb_agg(jsonb_build_object('aviamento_id', g.aviamento_id, 'variante_aviamento_id', g.variante_aviamento_id)
                   ORDER BY g.aviamento_id, g.variante_aviamento_id)
    INTO v_avi
    FROM (SELECT ca.aviamento_id, ca.variante_aviamento_id
            FROM public.cad_aviamentos ca
           WHERE ca.cad_id = _cad_id AND ca.aviamento_id IS NOT NULL
           GROUP BY 1, 2
          HAVING count(ca.quantidade_separar) = 0) g;
  -- Insumo: vazio = quantidade_enviar NULL e nada por tamanho (enviar_por_tamanho preenchido ja e conferencia).
  SELECT jsonb_agg(ce.id ORDER BY ce.id) INTO v_etq
    FROM public.cad_etiquetas ce
   WHERE ce.cad_id = _cad_id AND ce.quantidade_enviar IS NULL
     AND coalesce(ce.enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb;
  IF v_avi IS NOT NULL OR v_etq IS NOT NULL THEN
    RAISE EXCEPTION 'explosao_sem_conferencia: aviamentos=% insumos=%',
      coalesce(jsonb_array_length(v_avi), 0), coalesce(jsonb_array_length(v_etq), 0)
      USING ERRCODE = 'P0001',
            DETAIL = jsonb_build_object('aviamentos', coalesce(v_avi, '[]'::jsonb), 'insumos', coalesce(v_etq, '[]'::jsonb))::text;
  END IF;
END $function$;

CREATE OR REPLACE FUNCTION public._explosao_foto(_cad_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  -- {"<aviamento> · <variante> — a separar": valor do GRUPO (NULL = vazio), "<insumo> · <cor> — a enviar": valor da linha (NULL = vazio)}
  -- Par repetido (mesmo rotulo) ganha o sufixo " (2)", " (3)"... na ordem estavel (id), para o antes/depois casarem linha a linha.
  SELECT coalesce(jsonb_object_agg(x.rot, x.v), '{}'::jsonb)
    FROM (
      SELECT CASE WHEN y.n = 1 THEN y.rot ELSE y.rot || ' (' || y.n || ')' END AS rot, y.v
        FROM (
          SELECT z.rot, z.v, row_number() OVER (PARTITION BY z.rot ORDER BY z.o1, z.o2) AS n
            FROM (
              SELECT coalesce(a.codigo_nome, 'Aviamento') || ' · '
                     || coalesce(nullif(concat_ws(' - ', nullif(btrim(va.nome_variante), ''), c.nome, ap.nome), ''), 'Sem variante')
                     || ' — a separar' AS rot,
                     CASE WHEN count(ca.quantidade_separar) = 0 THEN NULL ELSE sum(ca.quantidade_separar) END AS v,
                     0::numeric AS o1,
                     ca.aviamento_id::text || '|' || coalesce(ca.variante_aviamento_id::text, '') AS o2
                FROM public.cad_aviamentos ca
                JOIN public.aviamentos a ON a.id = ca.aviamento_id
                LEFT JOIN public.variantes_aviamento va ON va.id = ca.variante_aviamento_id
                LEFT JOIN public.cores c ON c.id = va.cor_id
                LEFT JOIN public.cores_apelido ap ON ap.id = va.cor_apelido_id
               WHERE ca.cad_id = _cad_id AND ca.aviamento_id IS NOT NULL
               GROUP BY a.codigo_nome, ca.aviamento_id, ca.variante_aviamento_id, va.nome_variante, c.nome, ap.nome
              UNION ALL
              SELECT coalesce(e.nome, 'Insumo') || coalesce(' · ' || c2.nome, '') || ' — a enviar' AS rot,
                     ce.quantidade_enviar AS v,
                     coalesce(ce.consumo, 0) AS o1,
                     ce.id::text AS o2
                FROM public.cad_etiquetas ce
                LEFT JOIN public.etiquetas e ON e.id = ce.etiqueta_id
                LEFT JOIN public.cores c2 ON c2.id = ce.cor_id
               WHERE ce.cad_id = _cad_id
            ) z
        ) y
    ) x
$function$;
REVOKE EXECUTE ON FUNCTION public._explosao_semente_vazia() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._explosao_exige_conferencia(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._explosao_foto(uuid) FROM PUBLIC, anon, authenticated;
-- as 4 funcoes (troca exata sobre o texto vivo)
CREATE OR REPLACE FUNCTION public._salvar_explosao_aviamento_separar_core(_cad_id uuid, _linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE it jsonb; v_avi uuid; v_var uuid; v_val numeric; v_first uuid;
BEGIN
  IF jsonb_typeof(_linhas) = 'array' THEN
    FOR it IN SELECT value FROM jsonb_array_elements(_linhas) LOOP
      v_avi := NULLIF(it->>'aviamento_id','')::uuid;
      v_var := NULLIF(it->>'variante_aviamento_id','')::uuid;
      IF v_avi IS NULL OR NOT (it ? 'quantidade_separar') THEN CONTINUE; END IF;
      -- vazio (JSON null) fica NULL: GREATEST(NULL, 0) daria 0 e viraria "conferido"; numero: negativo vira 0, 2 casas (a coluna e numeric(10,2))
      v_val := CASE WHEN (it->>'quantidade_separar') IS NULL THEN NULL
                    ELSE ROUND(GREATEST((it->>'quantidade_separar')::numeric, 0), 2) END;
      SELECT id INTO v_first FROM public.cad_aviamentos
       WHERE cad_id = _cad_id AND aviamento_id = v_avi AND variante_aviamento_id IS NOT DISTINCT FROM v_var
       ORDER BY numero NULLS LAST, id LIMIT 1;
      IF v_first IS NULL THEN CONTINUE; END IF;
      IF NOT (it ? 'fmt') THEN
        -- aba velha (sem fmt): nunca transforma vazio em numero nem apaga o que ja foi conferido
        IF v_val IS NULL THEN CONTINUE; END IF;
        IF NOT EXISTS (SELECT 1 FROM public.cad_aviamentos
                        WHERE cad_id = _cad_id AND aviamento_id = v_avi AND variante_aviamento_id IS NOT DISTINCT FROM v_var
                          AND quantidade_separar IS NOT NULL) THEN
          RAISE EXCEPTION 'explosao_versao_antiga: recarregue a pagina para conferir as quantidades desta Explosao' USING ERRCODE = 'P0001';
        END IF;
      END IF;
      -- grupo vazio = todas as linhas NULL; numero (inclusive 0) = cheio na 1a linha, 0 nas demais. So escreve o que muda (nao sobe o rev nem o log a toa)
      UPDATE public.cad_aviamentos
         SET quantidade_separar = CASE WHEN v_val IS NULL THEN NULL WHEN id = v_first THEN v_val ELSE 0 END
       WHERE cad_id = _cad_id AND aviamento_id = v_avi AND variante_aviamento_id IS NOT DISTINCT FROM v_var
         AND quantidade_separar IS DISTINCT FROM CASE WHEN v_val IS NULL THEN NULL WHEN id = v_first THEN v_val ELSE 0 END;
    END LOOP;
  END IF;
END; $function$;

CREATE OR REPLACE FUNCTION public._salvar_explosao_etiqueta_enviar_core(_cad_id uuid, _linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE it jsonb; v_id uuid; v_val numeric;
BEGIN
  IF jsonb_typeof(_linhas) = 'array' THEN
    FOR it IN SELECT value FROM jsonb_array_elements(_linhas) LOOP
      v_id  := NULLIF(it->>'id','')::uuid;
      IF v_id IS NULL OR NOT (it ? 'quantidade_enviar') THEN CONTINUE; END IF;
      -- vazio (JSON null) fica NULL; numero: negativo vira 0, 2 casas (a coluna e numeric(10,2))
      v_val := CASE WHEN (it->>'quantidade_enviar') IS NULL THEN NULL
                    ELSE ROUND(GREATEST((it->>'quantidade_enviar')::numeric, 0), 2) END;
      IF NOT (it ? 'fmt') THEN
        -- aba velha (sem fmt): nunca transforma vazio em numero nem apaga o que ja foi conferido
        IF v_val IS NULL THEN CONTINUE; END IF;
        IF EXISTS (SELECT 1 FROM public.cad_etiquetas
                    WHERE id = v_id AND cad_id = _cad_id AND quantidade_enviar IS NULL
                      AND coalesce(enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb) THEN
          RAISE EXCEPTION 'explosao_versao_antiga: recarregue a pagina para conferir as quantidades desta Explosao' USING ERRCODE = 'P0001';
        END IF;
      END IF;
      UPDATE public.cad_etiquetas SET quantidade_enviar = v_val
       WHERE id = v_id AND cad_id = _cad_id AND quantidade_enviar IS DISTINCT FROM v_val;
    END LOOP;
  END IF;
END; $function$;

CREATE OR REPLACE FUNCTION public.salvar_explosao(_cad_id uuid, _variantes jsonb DEFAULT '[]'::jsonb, _aviamentos jsonb DEFAULT '[]'::jsonb, _etiquetas jsonb DEFAULT '[]'::jsonb, _rev_base integer DEFAULT NULL::integer, _enviar boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_modelo uuid; v_rev integer; v_baixa jsonb := jsonb_build_object('deficit', '[]'::jsonb);
  v_antes jsonb; v_depois jsonb; v_diff jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Nao autenticado' USING ERRCODE='42501'; END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Modulo criacao nao habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  SELECT tenant_id, modelo_id INTO v_tenant, v_modelo FROM public.cad WHERE id = _cad_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'nao_encontrado: cad' USING ERRCODE='P0002'; END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissao para este CAD' USING ERRCODE='42501';
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);  -- UMA vez, rev real
  v_antes := public._explosao_foto(_cad_id);  -- foto do "a separar/a enviar" ANTES (Auditoria)
  PERFORM public._salvar_explosao_metragem_core(_cad_id, _variantes);
  PERFORM public._salvar_explosao_aviamento_separar_core(_cad_id, _aviamentos);
  PERFORM public._salvar_explosao_etiqueta_enviar_core(_cad_id, _etiquetas);
  -- Auditoria: 1 evento por Salvar que mudou algum "a separar/a enviar" (quem, de, para; vazio = null). NUNCA derruba o Salvar.
  BEGIN
    v_depois := public._explosao_foto(_cad_id);
    SELECT jsonb_object_agg(ks.k, jsonb_build_object('de', v_antes -> ks.k, 'para', v_depois -> ks.k))
      INTO v_diff
      FROM (SELECT k FROM jsonb_object_keys(coalesce(v_antes, '{}'::jsonb) || coalesce(v_depois, '{}'::jsonb)) k) ks
     WHERE coalesce(v_antes -> ks.k, 'null'::jsonb) IS DISTINCT FROM coalesce(v_depois -> ks.k, 'null'::jsonb);
    PERFORM public._audit_evento_secao(v_modelo, v_tenant, 'Explosão', 'cad', v_diff);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  IF _enviar THEN
    PERFORM public._explosao_exige_conferencia(_cad_id);  -- linha sem conferencia BLOQUEIA o envio (P0001; a txn inteira volta)
    v_baixa := public._baixar_estoque_tecido_corte_core(_cad_id);  -- mesma txn
  END IF;
  SELECT rev INTO v_rev FROM public.cad WHERE id = _cad_id;  -- rev final pos-bump
  RETURN jsonb_build_object('cad_id', _cad_id, 'rev', v_rev, 'deficit', COALESCE(v_baixa->'deficit', '[]'::jsonb));
END; $function$;

CREATE OR REPLACE FUNCTION public.baixar_estoque_tecido_corte(_cad_id uuid, _rev_base integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);
  -- CAD de outra loja: recusa ANTES de dizer qual linha esta sem conferencia (sem oraculo; mesma mensagem do _core)
  IF EXISTS (SELECT 1 FROM public.cad k WHERE k.id = _cad_id
                AND k.tenant_id IS DISTINCT FROM public.get_user_tenant_id() AND NOT public.is_super_admin()) THEN
    RAISE EXCEPTION 'Sem permissão para este CAD';
  END IF;
  PERFORM public._explosao_exige_conferencia(_cad_id);  -- linha sem conferencia BLOQUEIA o envio ao corte
  RETURN public._baixar_estoque_tecido_corte_core(_cad_id);
END $function$;
DO $pos$
DECLARE
  r record;
  i int := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_explosao_aviamento_separar_core(uuid,jsonb)', '45552a29b1fa999d3c2f0f9693928b5d'),
      ('public._salvar_explosao_etiqueta_enviar_core(uuid,jsonb)', 'efbd6567dff7f7d503bb1b0faa84aa45'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', '0cb565695bea6617359b20c04973fe1f'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '0cefd720b078145dacf6b47c4701d2a9')
    ) AS t(sig, depois)
  LOOP
    i := i + 1;
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'lossg420_pos: % nao ficou no texto esperado (%)', r.sig, r.depois USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)) IS DISTINCT FROM current_setting('app.lossg420_antes_' || i, true) THEN
      RAISE EXCEPTION 'lossg420_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._explosao_semente_vazia()', 'c8ef4d938824285d432d758bc9187618'),
      ('public._explosao_exige_conferencia(uuid)', '70222ae64c9b27e090ddc01c9c5116ef'),
      ('public._explosao_foto(uuid)', '52f69902910b991d225a346997f8cfb1')
    ) AS t(sig, depois)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'lossg420_pos: helper % nao ficou no texto esperado', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'lossg420_pos: helper % executavel por anon/authenticated', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF public._explosao_semente_vazia() IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'lossg420_pos: a chave _explosao_semente_vazia() tem de nascer false' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
         AND p.proname IN ('_salvar_explosao_aviamento_separar_core', '_salvar_explosao_etiqueta_enviar_core', 'salvar_explosao', 'baixar_estoque_tecido_corte', '_explosao_semente_vazia', '_explosao_exige_conferencia', '_explosao_foto')) <> 7 THEN
    RAISE EXCEPTION 'lossg420_pos: sobrecarga inesperada de uma das 7 funcoes' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
