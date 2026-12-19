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
--   6) (I1) salvar_explosao_aviamento_separar(uuid,jsonb,integer) e salvar_explosao_etiqueta_enviar(uuid,jsonb,integer) PERDEM o EXECUTE de PUBLIC/anon/authenticated (service_role e dono ficam). Nenhuma
--      tela nem funcao do banco as chama (a tela usa a RPC unica desde 05/nov) e elas NAO usam os _core: gravariam vazio como 0, sem portao e sem Auditoria. O TEXTO delas nao muda.
--      A guarda so aceita a ACL conhecida (original ou ja fechada): assim a volta devolve a ACL EXATA, na mesma ordem.
--   7) (I3) card JA enviado (cad.enviado_corte) + Salvar SEM enviar: trocar um numero conferido por vazio e recusado, P0001 com prefixo ESTAVEL `explosao_esvaziar_enviado: aviamentos=N insumos=M`
--      e DETAIL no MESMO formato do erro de conferencia ({"aviamentos":[{"aviamento_id","variante_aviamento_id"}],"insumos":[<id>]}) listando so as linhas que ESVAZIARAM. 0 passa; vazio que ja era vazio passa;
--      card nao enviado segue livre. Mesma regra de grupo do portao (chama _explosao_exige_conferencia antes e depois dos gravadores). Com _enviar = true vale o portao (explosao_sem_conferencia).
--   8) salvar_explosao e baixar_estoque_tecido_corte conferem o portao DE NOVO depois do core da baixa (o core espera a trava corte_tenant; outro Salvar pode esvaziar uma linha nesse meio tempo: a txn volta).
--      A foto da Auditoria ANTES fica dentro do bloco protegido (se falhar, o Salvar segue sem o evento).
-- TRAVA: so catalogo (CREATE OR REPLACE FUNCTION); nenhuma tabela e travada. Qualquer hora; idempotente (aceita o ANTES ou o DEPOIS de cada funcao).
-- GUARDA lossg420_fn (P0001, nada muda): funcao com texto inesperado (outra frente mexeu), helper existente com texto diferente do DEPOIS (ex.: a 450000 ja ligou a chave: desfaca-a antes) ou ACL inesperada nas 2 funcoes antigas.
-- DEPLOY: banco ANTES do site (site novo + banco velho: o banco velho grava null como 0). Ordem da frente: 400000 -> 410000 -> 420000 -> 430000 -> 440000 -> SITE -> 450000.
-- VOLTA: supabase/rollback/20261231420000_explosao_conferencia_down.sql (devolve o texto de ANTES das 4 funcoes e o EXECUTE de authenticated nas 2 antigas; os 3 helpers FICAM, inertes; RECUSA se a chave estiver ligada ou se outra funcao citar um helper) e, depois e opcional,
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
--     DEPOIS d7849ee9f7515a4bce1fef719df8dde4
--   public.baixar_estoque_tecido_corte(uuid,integer)
--     ANTES  599d3e6fee1c6876aefdbec6777fbc4b
--     DEPOIS 479cdb6b622619c568872ec6de81f556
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
  j int := 0;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_explosao_aviamento_separar_core(uuid,jsonb)', '8a80a182942dc55f5bdf46de7aa759a0', '45552a29b1fa999d3c2f0f9693928b5d'),
      ('public._salvar_explosao_etiqueta_enviar_core(uuid,jsonb)', '3eae6b9b7ef286e1eef9956895b1dd25', 'efbd6567dff7f7d503bb1b0faa84aa45'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'c64e79a7bb2fb8aafcf7e297fafa4940', 'd7849ee9f7515a4bce1fef719df8dde4'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '599d3e6fee1c6876aefdbec6777fbc4b', '479cdb6b622619c568872ec6de81f556')
    ) AS t(sig, antes, depois)
  LOOP
    i := i + 1;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'lossg420_fn: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    PERFORM set_config('app.lossg420_antes_' || i, (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)), true);
  END LOOP;
  -- I1: as 2 funcoes antigas so perdem o EXECUTE; o texto NAO muda (guarda o md5 para a pos-condicao). A ACL de antes tem de ser a conhecida (original ou ja fechada): so assim a volta a devolve exata.
  FOR r IN SELECT * FROM (VALUES
      ('public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)'),
      ('public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)')
    ) AS t(sig)
  LOOP
    j := j + 1;
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'lossg420_fn: % nao existe - outra frente mexeu; gere de novo', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := (SELECT coalesce(p.proacl::text, '') FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig));
    IF v IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}' AND v IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
      RAISE EXCEPTION 'lossg420_fn: % com ACL inesperada (%) - a volta nao conseguiria devolve-la exata; confira os GRANTs', r.sig, v USING ERRCODE = 'P0001';
    END IF;
    PERFORM set_config('app.lossg420_velha_' || j, md5(pg_get_functiondef(to_regprocedure(r.sig))), true);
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
  v_ja boolean; v_det text; v_vz0 jsonb; v_vz1 jsonb; v_novo_avi jsonb; v_novo_etq jsonb;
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
  -- (I3) card JA enviado ao corte (cad.enviado_corte) + Salvar SEM enviar: trocar um numero conferido por vazio mexeria na baixa de aviamento/insumo (calculada ao vivo sobre o CAD enviado) sem portao.
  -- Foto dos "vazios" ANTES, pela MESMA regra do portao (_explosao_exige_conferencia: grupo aviamento x variante = todas as linhas NULL; insumo = NULL e nada por tamanho).
  v_ja := NOT coalesce(_enviar, false) AND coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
  IF v_ja THEN
    BEGIN
      PERFORM public._explosao_exige_conferencia(_cad_id);
      v_vz0 := '{"aviamentos":[],"insumos":[]}'::jsonb;
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
      GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
      v_vz0 := v_det::jsonb;
    END;
  END IF;
  BEGIN
    v_antes := public._explosao_foto(_cad_id);  -- foto do "a separar/a enviar" ANTES (Auditoria); se falhar, o Salvar segue sem o evento
  EXCEPTION WHEN OTHERS THEN
    v_antes := NULL;
  END;
  PERFORM public._salvar_explosao_metragem_core(_cad_id, _variantes);
  PERFORM public._salvar_explosao_aviamento_separar_core(_cad_id, _aviamentos);
  PERFORM public._salvar_explosao_etiqueta_enviar_core(_cad_id, _etiquetas);
  IF v_ja THEN
    -- (I3) vazios DEPOIS menos vazios ANTES = linhas que passaram de numero para vazio: recusa o Salvar inteiro (P0001; a txn volta; DETAIL no formato do portao).
    -- 0 passa; vazio que ja era vazio passa; fora do BEGIN...EXCEPTION da Auditoria (o RAISE nao pode ser engolido).
    BEGIN
      PERFORM public._explosao_exige_conferencia(_cad_id);
      v_vz1 := '{"aviamentos":[],"insumos":[]}'::jsonb;
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
      GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
      v_vz1 := v_det::jsonb;
    END;
    SELECT jsonb_agg(e.v ORDER BY e.o) INTO v_novo_avi
      FROM jsonb_array_elements(coalesce(v_vz1 -> 'aviamentos', '[]'::jsonb)) WITH ORDINALITY AS e(v, o)
     WHERE NOT (coalesce(v_vz0 -> 'aviamentos', '[]'::jsonb) @> jsonb_build_array(e.v));
    SELECT jsonb_agg(e.v ORDER BY e.o) INTO v_novo_etq
      FROM jsonb_array_elements(coalesce(v_vz1 -> 'insumos', '[]'::jsonb)) WITH ORDINALITY AS e(v, o)
     WHERE NOT (coalesce(v_vz0 -> 'insumos', '[]'::jsonb) @> jsonb_build_array(e.v));
    IF v_novo_avi IS NOT NULL OR v_novo_etq IS NOT NULL THEN
      RAISE EXCEPTION 'explosao_esvaziar_enviado: aviamentos=% insumos=%',
        coalesce(jsonb_array_length(v_novo_avi), 0), coalesce(jsonb_array_length(v_novo_etq), 0)
        USING ERRCODE = 'P0001',
              DETAIL = jsonb_build_object('aviamentos', coalesce(v_novo_avi, '[]'::jsonb), 'insumos', coalesce(v_novo_etq, '[]'::jsonb))::text;
    END IF;
  END IF;
  -- Auditoria: 1 evento por Salvar que mudou algum "a separar/a enviar" (quem, de, para; vazio = null). NUNCA derruba o Salvar (sem a foto de antes, nao grava o evento).
  BEGIN
    IF v_antes IS NOT NULL THEN
      v_depois := public._explosao_foto(_cad_id);
      SELECT jsonb_object_agg(ks.k, jsonb_build_object('de', v_antes -> ks.k, 'para', v_depois -> ks.k))
        INTO v_diff
        FROM (SELECT k FROM jsonb_object_keys(coalesce(v_antes, '{}'::jsonb) || coalesce(v_depois, '{}'::jsonb)) k) ks
       WHERE coalesce(v_antes -> ks.k, 'null'::jsonb) IS DISTINCT FROM coalesce(v_depois -> ks.k, 'null'::jsonb);
      PERFORM public._audit_evento_secao(v_modelo, v_tenant, 'Explosão', 'cad', v_diff);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  IF _enviar THEN
    PERFORM public._explosao_exige_conferencia(_cad_id);  -- linha sem conferencia BLOQUEIA o envio (P0001; a txn inteira volta)
    v_baixa := public._baixar_estoque_tecido_corte_core(_cad_id);  -- mesma txn
    PERFORM public._explosao_exige_conferencia(_cad_id);  -- de novo: o core espera a trava corte_tenant e outro Salvar pode ter esvaziado uma linha nesse meio tempo (a txn inteira volta)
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
DECLARE v_r jsonb;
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
  v_r := public._baixar_estoque_tecido_corte_core(_cad_id);
  PERFORM public._explosao_exige_conferencia(_cad_id);  -- de novo: o core espera a trava corte_tenant e outro Salvar pode ter esvaziado uma linha nesse meio tempo (a txn inteira volta)
  RETURN v_r;
END $function$;

-- I1: as 2 funcoes antigas deixam de ser chamaveis pelo usuario (nenhuma tela as chama; a RPC unica salvar_explosao e a porta)
REVOKE EXECUTE ON FUNCTION public.salvar_explosao_aviamento_separar(uuid,jsonb,integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer) FROM PUBLIC, anon, authenticated;
DO $pos$
DECLARE
  r record;
  i int := 0;
  j int := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_explosao_aviamento_separar_core(uuid,jsonb)', '45552a29b1fa999d3c2f0f9693928b5d'),
      ('public._salvar_explosao_etiqueta_enviar_core(uuid,jsonb)', 'efbd6567dff7f7d503bb1b0faa84aa45'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'd7849ee9f7515a4bce1fef719df8dde4'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '479cdb6b622619c568872ec6de81f556')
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
      ('public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)'),
      ('public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)')
    ) AS t(sig)
  LOOP
    j := j + 1;
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM current_setting('app.lossg420_velha_' || j, true) THEN
      RAISE EXCEPTION 'lossg420_pos: o texto de % mudou (so o EXECUTE devia mudar)', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT coalesce(p.proacl::text, '') FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)) IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
      RAISE EXCEPTION 'lossg420_pos: a ACL de % nao ficou fechada', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0)
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'lossg420_pos: % ainda executavel por anon/authenticated/PUBLIC (ou service_role perdeu o EXECUTE)', r.sig USING ERRCODE = 'P0001';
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
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('salvar_explosao_aviamento_separar', 'salvar_explosao_etiqueta_enviar')) <> 2 THEN
    RAISE EXCEPTION 'lossg420_pos: sobrecarga inesperada de uma das 2 funcoes antigas' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
